package authorizationfixtures

import (
	"context"
	"log/slog"

	"github.com/casbin/casbin/v3"
	"github.com/notopia-uit/notopia/internal/authorization/policy"
	"gorm.io/gorm"
)

type Fixtures struct {
	enforcer *casbin.TransactionalEnforcer
	db       *gorm.DB
	logger   *slog.Logger
}

func NewFixtures(enforcer *casbin.TransactionalEnforcer, db *gorm.DB, logger *slog.Logger) *Fixtures {
	return &Fixtures{
		enforcer: enforcer,
		db:       db,
		logger:   logger,
	}
}

var ProvideFixtures = NewFixtures

// Run is add-only and assumes the policy matrix was already seeded. It fails
// while a serve process holds the policy guard.
func (f *Fixtures) Run(ctx context.Context) error {
	if err := policy.LoadFixtures(ctx, f.enforcer, f.db); err != nil {
		return err
	}
	f.logger.InfoContext(ctx, "authorization fixture policies loaded")
	return nil
}
