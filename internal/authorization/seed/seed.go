package seed

import (
	"context"
	"log/slog"

	"github.com/casbin/casbin/v3"
	"github.com/notopia-uit/notopia/internal/authorization/policy"
	"gorm.io/gorm"
)

type Seeder struct {
	enforcer *casbin.TransactionalEnforcer
	db       *gorm.DB
	logger   *slog.Logger
}

func NewSeeder(enforcer *casbin.TransactionalEnforcer, db *gorm.DB, logger *slog.Logger) *Seeder {
	return &Seeder{
		enforcer: enforcer,
		db:       db,
		logger:   logger,
	}
}

var ProvideSeeder = NewSeeder

// Run is idempotent: the policy matrix is reconciled with policy.csv in a
// single transaction, runtime memberships are preserved. It fails while a
// serve process holds the policy guard.
func (s *Seeder) Run(ctx context.Context) error {
	if err := policy.Seed(ctx, s.enforcer, s.db); err != nil {
		return err
	}
	s.logger.InfoContext(ctx, "authorization policy matrix seeded")
	return nil
}
