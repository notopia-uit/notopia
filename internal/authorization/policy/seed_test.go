package policy_test

import (
	"context"
	"fmt"
	"path/filepath"
	"sync"
	"testing"

	"github.com/casbin/casbin/v3"
	"github.com/casbin/casbin/v3/model"
	gormadapter "github.com/casbin/gorm-adapter/v3"
	"github.com/glebarez/sqlite"
	"github.com/notopia-uit/notopia/internal/authorization/policy"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestSeed_AddsMissingRowsOnExistingDatabase(t *testing.T) {
	enforcer, db := newPersistentEnforcer(t, filepath.Join(t.TempDir(), "casbin.db"))
	require.NoError(t, policy.Seed(context.Background(), enforcer, db))

	removed, err := enforcer.RemovePolicies([][]string{
		{"owner", "workspace", "billing_read"},
		{"owner", "workspace", "billing_manage"},
		{"editor", "workspace", "billing_read"},
		{"viewer", "workspace", "billing_read"},
	})
	require.NoError(t, err)
	require.True(t, removed)

	hasBilling, err := enforcer.HasPolicy("owner", "workspace", "billing_read")
	require.NoError(t, err)
	require.False(t, hasBilling)

	require.NoError(t, policy.Seed(context.Background(), enforcer, db))

	for _, rule := range [][]string{
		{"owner", "workspace", "read"},
		{"owner", "workspace", "billing_read"},
		{"owner", "workspace", "billing_manage"},
		{"editor", "workspace", "billing_read"},
		{"viewer", "workspace", "billing_read"},
	} {
		ok, err := enforcer.HasPolicy(rule)
		require.NoError(t, err)
		assert.True(t, ok, rule)
	}

	require.NoError(t, policy.Seed(context.Background(), enforcer, db), "seed must be idempotent")

	require.NoError(t, enforcer.LoadPolicy())
	ok, err := enforcer.HasPolicy("viewer", "workspace", "billing_read")
	require.NoError(t, err)
	assert.True(t, ok, "rows must be persisted to the adapter")
}

func newPersistentEnforcer(t *testing.T, path string) (*casbin.TransactionalEnforcer, *gorm.DB) {
	t.Helper()

	m, err := model.NewModelFromString(policy.ModelConf)
	require.NoError(t, err)

	db, err := gorm.Open(sqlite.Open(path), &gorm.Config{})
	require.NoError(t, err)

	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = sqlDB.Close() })

	adapter, err := gormadapter.NewTransactionalAdapterByDB(db)
	require.NoError(t, err)

	enforcer, err := casbin.NewTransactionalEnforcer(m, adapter)
	require.NoError(t, err)
	return enforcer, db
}

func TestSeed_KeepsPersistedMembershipsAcrossRestart(t *testing.T) {
	const workspace = "workspace:aaaaaaaa-0000-4000-8000-000000000001"
	path := filepath.Join(t.TempDir(), "casbin.db")

	first, firstDB := newPersistentEnforcer(t, path)
	require.NoError(t, policy.Seed(context.Background(), first, firstDB))
	added, err := first.AddGroupingPolicy("user:999", "owner", workspace)
	require.NoError(t, err)
	require.True(t, added)

	restarted, restartedDB := newPersistentEnforcer(t, path)
	require.NoError(t, policy.Seed(context.Background(), restarted, restartedDB))

	ok, err := restarted.Enforce("user:999", workspace, "workspace", "read")
	require.NoError(t, err)
	assert.True(t, ok, "persisted membership must survive seed")

	require.NoError(t, policy.LoadFixtures(context.Background(), restarted, restartedDB))

	ok, err = restarted.Enforce("user:999", workspace, "workspace", "read")
	require.NoError(t, err)
	assert.True(t, ok, "persisted membership must survive fixtures")

	ok, err = restarted.Enforce(
		"user:111",
		"workspace:00000000-0000-4000-8000-000000000111",
		"workspace",
		"read",
	)
	require.NoError(t, err)
	assert.True(t, ok, "fixture membership must be effective")
}

func TestSeed_PrunesStalePolicies(t *testing.T) {
	enforcer, db := newPersistentEnforcer(t, filepath.Join(t.TempDir(), "casbin.db"))
	_, err := enforcer.AddPolicy("viewer", "workspace", "delete")
	require.NoError(t, err)

	require.NoError(t, policy.Seed(context.Background(), enforcer, db))
	require.NoError(t, policy.Seed(context.Background(), enforcer, db))

	stale, err := enforcer.HasPolicy("viewer", "workspace", "delete")
	require.NoError(t, err)
	assert.False(t, stale)

	kept, err := enforcer.HasPolicy("viewer", "workspace", "read")
	require.NoError(t, err)
	assert.True(t, kept)

	require.NoError(t, enforcer.LoadPolicy())
	stale, err = enforcer.HasPolicy("viewer", "workspace", "delete")
	require.NoError(t, err)
	assert.False(t, stale, "prune must be persisted")
}

func TestSeed_ReconcilesG2Exactly(t *testing.T) {
	enforcer, db := newPersistentEnforcer(t, filepath.Join(t.TempDir(), "casbin.db"))
	stale := []string{"ticket", "workspace_item"}
	_, err := enforcer.AddNamedGroupingPolicy("g2", stale)
	require.NoError(t, err)

	drift, err := policy.DetectDrift(enforcer)
	require.NoError(t, err)
	assert.Contains(t, drift.Unexpected, append([]string{"g2"}, stale...))

	require.NoError(t, policy.Seed(context.Background(), enforcer, db))

	drift, err = policy.DetectDrift(enforcer)
	require.NoError(t, err)
	assert.True(t, drift.IsEmpty(), "seed must reconcile g2 exactly")

	require.NoError(t, enforcer.LoadPolicy())
	exists, err := enforcer.HasNamedGroupingPolicy("g2", stale)
	require.NoError(t, err)
	assert.False(t, exists, "stale g2 rule must be pruned from the database")
}

func TestSeed_DeduplicatesRows(t *testing.T) {
	enforcer, db := newPersistentEnforcer(t, filepath.Join(t.TempDir(), "casbin.db"))
	// The adapter enforces a unique index on rule tuples; drop it to simulate
	// an old table created without it, where duplicates can exist.
	require.NoError(t, db.Migrator().DropIndex(&gormadapter.CasbinRule{}, "idx_casbin_rule"))
	for range 2 {
		require.NoError(t, db.Create(&gormadapter.CasbinRule{
			Ptype: "p", V0: "owner", V1: "workspace", V2: "read",
		}).Error)
	}

	require.NoError(t, policy.Seed(context.Background(), enforcer, db))
	require.EqualValues(t, 1, countRuleRows(t, db, "p", []string{"owner", "workspace", "read"}))
}

// failOpKey marks the context with the operation whose persistence call must
// fail; injectFailure registers gorm callbacks reading it.
type failOpKey struct{}

func ctxWithFailure(ctx context.Context, op string) context.Context {
	return context.WithValue(ctx, failOpKey{}, op)
}

// injectFailure makes the given persistence operation fail when the seed
// context is armed with ctxWithFailure for that operation.
func injectFailure(t *testing.T, db *gorm.DB, op string) {
	t.Helper()
	inject := func(tx *gorm.DB) {
		if want, _ := tx.Statement.Context.Value(failOpKey{}).(string); want == op {
			_ = tx.AddError(fmt.Errorf("injected %s failure", op))
		}
	}
	var register func() error
	switch op {
	case "delete":
		register = func() error {
			return db.Callback().Delete().After("gorm:delete").Register("test_inject_failure", inject)
		}
	case "create":
		register = func() error {
			return db.Callback().Create().After("gorm:create").Register("test_inject_failure", inject)
		}
	default:
		t.Fatalf("unsupported op %q", op)
	}
	require.NoError(t, register())
}

func TestSeed_DeleteErrorPropagatesAndLeavesStateUnchanged(t *testing.T) {
	enforcer, db := newPersistentEnforcer(t, filepath.Join(t.TempDir(), "casbin.db"))
	require.NoError(t, db.Create(&gormadapter.CasbinRule{
		Ptype: "p", V0: "viewer", V1: "workspace", V2: "delete",
	}).Error)

	injectFailure(t, db, "delete")
	err := policy.Seed(ctxWithFailure(context.Background(), "delete"), enforcer, db)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "failed to delete stale rules")
	assert.Contains(t, err.Error(), "injected delete failure")

	require.EqualValues(t, 1, countRuleRows(t, db, "p", []string{"viewer", "workspace", "delete"}),
		"failed seed must not remove the stale row")
	require.EqualValues(t, 0, countRuleRows(t, db, "p", []string{"owner", "workspace", "read"}),
		"failed seed must not add rules either")
}

func TestSeed_InsertFailureRollsBackDeletes(t *testing.T) {
	enforcer, db := newPersistentEnforcer(t, filepath.Join(t.TempDir(), "casbin.db"))
	require.NoError(t, db.Create(&gormadapter.CasbinRule{
		Ptype: "p", V0: "viewer", V1: "workspace", V2: "delete",
	}).Error)

	injectFailure(t, db, "create")
	err := policy.Seed(ctxWithFailure(context.Background(), "create"), enforcer, db)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "failed to insert missing rules")

	require.EqualValues(t, 1, countRuleRows(t, db, "p", []string{"viewer", "workspace", "delete"}),
		"the stale row deletion must be rolled back together with the failed insert")
	require.EqualValues(t, 0, countRuleRows(t, db, "p", []string{"owner", "workspace", "read"}),
		"no rule must be inserted when the insert fails")
}

func TestSeed_CancelledContextMakesNoChanges(t *testing.T) {
	enforcer, db := newPersistentEnforcer(t, filepath.Join(t.TempDir(), "casbin.db"))
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	err := policy.Seed(ctx, enforcer, db)
	require.ErrorIs(t, err, context.Canceled)
	require.EqualValues(t, 0, countAllRows(t, db))
}

func TestLoadFixtures_IsAddOnly(t *testing.T) {
	enforcer, db := newPersistentEnforcer(t, filepath.Join(t.TempDir(), "casbin.db"))
	require.NoError(t, db.Create(&gormadapter.CasbinRule{
		Ptype: "g2", V0: "ticket", V1: "workspace_item",
	}).Error)

	require.NoError(t, policy.LoadFixtures(context.Background(), enforcer, db))

	require.EqualValues(t, 1, countRuleRows(t, db, "g2", []string{"ticket", "workspace_item"}),
		"fixtures must be add-only and keep existing rows")
	require.EqualValues(t, 8, countPtypeRows(t, db, "g"),
		"all fixture memberships must be inserted")
}

func TestSeed_ConcurrentSeedsSerializeOnOneDatabase(t *testing.T) {
	path := filepath.Join(t.TempDir(), "casbin.db")

	enforcer, db := newPersistentEnforcer(t, path)
	require.NoError(t, policy.Seed(context.Background(), enforcer, db), "migrate the table first")

	const runs = 4
	errs := make([]error, runs)
	var wg sync.WaitGroup
	for i := range runs {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			m, err := model.NewModelFromString(policy.ModelConf)
			if err != nil {
				errs[i] = err
				return
			}
			adapter, err := gormadapter.NewTransactionalAdapterByDB(db)
			if err != nil {
				errs[i] = err
				return
			}
			e, err := casbin.NewTransactionalEnforcer(m, adapter)
			if err != nil {
				errs[i] = err
				return
			}
			errs[i] = policy.Seed(context.Background(), e, db)
		}(i)
	}
	wg.Wait()

	for i, err := range errs {
		require.NoError(t, err, "seed run %d", i)
	}

	drift, err := policy.DetectDrift(enforcer)
	require.NoError(t, err)
	assert.True(t, drift.IsEmpty(), "concurrent seeds must converge to the exact matrix")
}

func TestSeed_SurfacesDatabaseErrors(t *testing.T) {
	enforcer, db := newPersistentEnforcer(t, filepath.Join(t.TempDir(), "casbin.db"))
	require.NoError(t, db.Migrator().DropTable("casbin_rule"))

	err := policy.Seed(context.Background(), enforcer, db)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "failed to read casbin rules")
}

func TestDetectDrift(t *testing.T) {
	enforcer, db := newPersistentEnforcer(t, filepath.Join(t.TempDir(), "casbin.db"))

	drift, err := policy.DetectDrift(enforcer)
	require.NoError(t, err)
	assert.NotEmpty(t, drift.Missing)

	require.NoError(t, policy.Seed(context.Background(), enforcer, db))

	drift, err = policy.DetectDrift(enforcer)
	require.NoError(t, err)
	assert.True(t, drift.IsEmpty())

	_, err = enforcer.AddPolicy("viewer", "workspace", "delete")
	require.NoError(t, err)
	_, err = enforcer.AddNamedGroupingPolicy("g2", []string{"ticket", "workspace_item"})
	require.NoError(t, err)

	drift, err = policy.DetectDrift(enforcer)
	require.NoError(t, err)
	assert.Empty(t, drift.Missing)
	assert.ElementsMatch(t, [][]string{
		{"p", "viewer", "workspace", "delete"},
		{"g2", "ticket", "workspace_item"},
	}, drift.Unexpected)
}

func countRuleRows(t *testing.T, db *gorm.DB, ptype string, rule []string) int64 {
	t.Helper()
	return countRuleRowsFiltered(t, db, ptype, rule, false)
}

func countPtypeRows(t *testing.T, db *gorm.DB, ptype string) int64 {
	t.Helper()
	return countRuleRowsFiltered(t, db, ptype, nil, true)
}

func countAllRows(t *testing.T, db *gorm.DB) int64 {
	t.Helper()
	var rows []gormadapter.CasbinRule
	require.NoError(t, db.Find(&rows).Error)
	return int64(len(rows))
}

// countRuleRowsFiltered counts stored rows of ptype whose rule equals the
// given one, comparing trailing-empty-trimmed fields like the sync does.
func countRuleRowsFiltered(t *testing.T, db *gorm.DB, ptype string, rule []string, anyRule bool) int64 {
	t.Helper()
	var rows []gormadapter.CasbinRule
	require.NoError(t, db.Where("ptype = ?", ptype).Find(&rows).Error)
	var count int64
	for _, row := range rows {
		if anyRule {
			count++
			continue
		}
		fields := []string{row.V0, row.V1, row.V2, row.V3, row.V4, row.V5}
		for len(fields) > 0 && fields[len(fields)-1] == "" {
			fields = fields[:len(fields)-1]
		}
		if fmt.Sprint(fields) == fmt.Sprint(rule) {
			count++
		}
	}
	return count
}
