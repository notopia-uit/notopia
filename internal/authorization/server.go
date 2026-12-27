package authorization

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/notopia-uit/notopia/internal/authorization/app"
	"github.com/notopia-uit/notopia/internal/authorization/controller/grpc"
	"github.com/notopia-uit/notopia/internal/authorization/controller/health"
	"github.com/notopia-uit/notopia/internal/authorization/policy"
	"github.com/notopia-uit/notopia/pkg/common/cli"
	commonconfig "github.com/notopia-uit/notopia/pkg/common/config"
	"github.com/notopia-uit/notopia/pkg/otel"
	"golang.org/x/sync/errgroup"
	"gorm.io/gorm"
)

// guardVerifyInterval bounds how long the process keeps serving after its
// policy guard lock is lost (database restart, network partition).
// guardVerifyTimeout bounds each verification so a connection stuck on a
// network partition reports the loss instead of hanging.
const (
	guardVerifyInterval = 2 * time.Second
	guardVerifyTimeout  = 3 * time.Second
)

type Server struct {
	grpc   *grpc.Server
	health *health.Health
	logger *slog.Logger
	app    *app.App
	guard  *policy.Guard
}

func NewServer(
	ctx context.Context,
	grpc *grpc.Server,
	health *health.Health,
	logger *slog.Logger,
	globalOtel otel.Global,
	generalCfg *commonconfig.General,
	authApp *app.App,
	db *gorm.DB,
) (s *Server, err error) {
	slog.SetDefault(logger)

	// Acquire the guard before reading any policy: it blocks while another
	// process finishes a policy mutation, so the snapshot read below is
	// guaranteed current. Fail closed if it cannot be taken.
	guard, err := policy.AcquireGuard(ctx, db)
	if err != nil {
		return nil, fmt.Errorf("failed to acquire policy guard; refusing to serve (fail closed): %w", err)
	}
	defer func() {
		if s == nil {
			if err := guard.Release(); err != nil {
				logger.WarnContext(ctx, "failed to release policy guard during startup failure", slog.Any("error", err))
			}
		}
	}()

	// The enforcer was loaded during construction, possibly before a mutation
	// guarded above finished: reload under the guard.
	if err := authApp.Enforcer.LoadPolicy(); err != nil {
		return nil, fmt.Errorf("failed to reload authorization policy under guard; refusing to serve (fail closed): %w", err)
	}

	drift, err := policy.DetectDrift(authApp.Enforcer)
	switch {
	case err != nil:
		return nil, fmt.Errorf("failed to verify authorization policy matrix; refusing to serve (fail closed), seed with `cmd/authorization seed-atomic` first: %w", err)
	case !drift.IsEmpty():
		return nil, fmt.Errorf(
			"authorization policy matrix is missing or outdated (%d missing, %d unexpected rules); refusing to serve (fail closed), seed with `cmd/authorization seed-atomic` first",
			len(drift.Missing),
			len(drift.Unexpected),
		)
	}

	s = &Server{
		grpc:   grpc,
		health: health,
		logger: logger,
		app:    authApp,
		guard:  guard,
	}
	return s, nil
}

var _ cli.Runner = (*Server)(nil)

var ProvideServer = NewServer

func (s *Server) Run(ctx context.Context) error {
	defer func() {
		if err := s.guard.Release(); err != nil {
			s.logger.WarnContext(ctx, "failed to release policy guard on shutdown", slog.Any("error", err))
		}
	}()

	g, ctx := errgroup.WithContext(ctx)
	grpcShutdownTimeout := 10 * time.Second
	healthShutdownTimeout := 5 * time.Second

	g.Go(func() error {
		ticker := time.NewTicker(guardVerifyInterval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return nil
			case <-ticker.C:
				verifyCtx, cancel := context.WithTimeout(ctx, guardVerifyTimeout)
				err := s.guard.Verify(verifyCtx)
				cancel()
				if err != nil && ctx.Err() == nil {
					// Drop connections immediately instead of going through
					// the graceful-stop window: keep serving after the lock
					// is gone would let requests run against a policy matrix
					// another process may already be replacing. A cancelled
					// outer context means normal shutdown, not a lock loss.
					s.logger.ErrorContext(
						ctx, "policy guard lost, dropping connections (fail closed)",
						slog.Any("error", err),
					)
					s.grpc.Stop()
					return fmt.Errorf("policy guard lost, refusing to serve (fail closed): %w", err)
				}
				if err != nil {
					return nil
				}
			}
		}
	})

	g.Go(func() error {
		go func() {
			<-ctx.Done()
			done := make(chan struct{})
			go func() {
				s.grpc.GracefulStop()
				close(done)
			}()
			select {
			case <-done:
			case <-time.After(grpcShutdownTimeout):
				s.logger.WarnContext(ctx, "grpc shutdown timed out")
				s.grpc.Stop()
			}
		}()
		if err := s.grpc.Run(); err != nil {
			return fmt.Errorf("failed to run grpc server: %w", err)
		}
		return nil
	})

	g.Go(func() error {
		go func() {
			<-ctx.Done()
			shutdownCtx, cancel := context.WithTimeout(context.Background(), healthShutdownTimeout)
			defer cancel()
			if err := s.health.Shutdown(shutdownCtx); err != nil {
				s.logger.ErrorContext(ctx, "failed to shutdown health server", slog.Any("error", err))
			}
		}()
		if err := s.health.Run(); err != nil {
			return fmt.Errorf("failed to run health server: %w", err)
		}
		return nil
	})

	return g.Wait()
}
