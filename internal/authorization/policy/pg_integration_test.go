package policy

// PostgreSQL integration tests for policy seeding and the guard lock.
// Skipped unless NOTOPIA_TEST_AUTHORIZATION_PG_DSN points at a disposable
// database, e.g.:
//
//	docker run -d --name authorization-test-pg \
//	  -e POSTGRES_PASSWORD=temporary-test-password \
//	  -e POSTGRES_DB=authorization_test \
//	  -p 32768:5432 postgres:18.7-alpine3.23
//	NOTOPIA_TEST_AUTHORIZATION_PG_DSN='postgres://postgres:temporary-test-password@127.0.0.1:32768/authorization_test?sslmode=disable' \
//	  go test ./internal/authorization/policy/ -run TestPG
//
// Use a throwaway database: the tests mutate the casbin_rule table and hold
// advisory locks.

import (
	"context"
	"os"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/casbin/casbin/v3"
	"github.com/casbin/casbin/v3/model"
	gormadapter "github.com/casbin/gorm-adapter/v3"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

func newPGDB(t *testing.T) *gorm.DB {
	t.Helper()
	dsn := os.Getenv("NOTOPIA_TEST_AUTHORIZATION_PG_DSN")
	if dsn == "" {
		t.Skip("NOTOPIA_TEST_AUTHORIZATION_PG_DSN not set; skipping PostgreSQL integration test")
	}
	db, err := gorm.Open(postgres.New(postgres.Config{
		DriverName: "pgx",
		DSN:        dsn,
	}), &gorm.Config{})
	require.NoError(t, err, "connect to test PostgreSQL")
	sqlDB, err := db.DB()
	require.NoError(t, err)
	t.Cleanup(func() { _ = sqlDB.Close() })

	// The adapter migrates lazily; migrate here so resetRules can run before
	// the first enforcer operation.
	require.NoError(t, db.AutoMigrate(&gormadapter.CasbinRule{}))
	require.NoError(t, db.Exec(
		"CREATE UNIQUE INDEX IF NOT EXISTS idx_casbin_rule ON casbin_rule (ptype,v0,v1,v2,v3,v4,v5)",
	).Error)
	return db
}

func newPGENforcer(t *testing.T, db *gorm.DB) *casbin.TransactionalEnforcer {
	t.Helper()
	m, err := model.NewModelFromString(ModelConf)
	require.NoError(t, err)
	adapter, err := gormadapter.NewTransactionalAdapterByDB(db)
	require.NoError(t, err)
	enforcer, err := casbin.NewTransactionalEnforcer(m, adapter)
	require.NoError(t, err)
	return enforcer
}

// resetRules clears casbin_rule so tests start from a known state.
func resetRules(t *testing.T, db *gorm.DB) {
	t.Helper()
	require.NoError(t, db.Where("1 = 1").Delete(&gormadapter.CasbinRule{}).Error)
}

func TestPGSeed_ReconcilesExactlyAndReportsNoDrift(t *testing.T) {
	db := newPGDB(t)
	resetRules(t, db)
	enforcer := newPGENforcer(t, db)

	require.NoError(t, db.Create(&gormadapter.CasbinRule{Ptype: "p", V0: "stale", V1: "obj", V2: "act"}).Error)
	require.NoError(t, db.Create(&gormadapter.CasbinRule{Ptype: "p", V0: "owner", V1: "workspace", V2: "read"}).Error)

	require.NoError(t, Seed(context.Background(), enforcer, db))

	var pRows []gormadapter.CasbinRule
	require.NoError(t, db.Where("ptype = ?", "p").Find(&pRows).Error)
	for _, row := range pRows {
		require.NotEqual(t, "stale", row.V0, "stale p rule must be pruned")
	}
	require.Len(t, pRows, 16, "exact reconciliation must leave exactly the CSV p rules")

	drift, err := DetectDrift(enforcer)
	require.NoError(t, err)
	assert.True(t, drift.IsEmpty())
}

func TestPGSeed_SerializedAcrossEnforcers(t *testing.T) {
	db := newPGDB(t)
	resetRules(t, db)
	seedEnforcer := newPGENforcer(t, db)
	require.NoError(t, Seed(context.Background(), seedEnforcer, db), "migrate the table first")

	const runs = 4
	enforcers := make([]*casbin.TransactionalEnforcer, runs)
	for i := range enforcers {
		enforcers[i] = newPGENforcer(t, db)
	}
	errs := make([]error, runs)
	var wg sync.WaitGroup
	for i := range runs {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			errs[i] = Seed(context.Background(), enforcers[i], db)
		}(i)
	}
	wg.Wait()
	for i, err := range errs {
		require.NoError(t, err, "seed run %d", i)
	}

	drift, err := DetectDrift(seedEnforcer)
	require.NoError(t, err)
	assert.True(t, drift.IsEmpty())
}

func TestPGSeed_FailsClosedWhileGuardHeld(t *testing.T) {
	db := newPGDB(t)
	resetRules(t, db)
	enforcer := newPGENforcer(t, db)

	guard, err := AcquireGuard(context.Background(), db)
	require.NoError(t, err)

	err = Seed(context.Background(), enforcer, db)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "serve process holds the policy guard")

	var rows []gormadapter.CasbinRule
	require.NoError(t, db.Find(&rows).Error)
	assert.Empty(t, rows, "seed must not mutate while a serve process holds the guard")

	_ = guard.Release()

	require.NoError(t, Seed(context.Background(), enforcer, db),
		"seed must succeed once the guard is released")
}

// holdGuardKey runs a transaction that holds the exclusive guard lock until
// release is closed, so tests can simulate an in-flight seed. The holding
// channel closes once the lock is actually held.
func holdGuardKey(t *testing.T, db *gorm.DB, release <-chan struct{}) (done <-chan error, holding <-chan struct{}) {
	t.Helper()
	doneCh := make(chan error, 1)
	holdingCh := make(chan struct{})
	go func() {
		doneCh <- db.Transaction(func(tx *gorm.DB) error {
			if err := tx.Exec("SELECT pg_advisory_xact_lock(?)", guardLockKey).Error; err != nil {
				return err
			}
			close(holdingCh)
			<-release
			return nil
		})
	}()
	return doneCh, holdingCh
}

func TestPGGuard_BlocksUntilSeedFinishes(t *testing.T) {
	db := newPGDB(t)

	release := make(chan struct{})
	seedDone, holding := holdGuardKey(t, db, release)
	<-holding

	var acquired atomic.Bool
	guardErr := make(chan error, 1)
	go func() {
		guard, err := AcquireGuard(context.Background(), db)
		if err == nil {
			defer func() { _ = guard.Release() }()
		}
		acquired.Store(err == nil)
		guardErr <- err
	}()

	// The guard must not be acquirable while the seed transaction holds the key.
	time.Sleep(100 * time.Millisecond)
	assert.False(t, acquired.Load(),
		"guard must block while a seed transaction holds the exclusive lock")

	close(release)
	require.NoError(t, <-seedDone)

	select {
	case err := <-guardErr:
		require.NoError(t, err, "guard must be acquirable once the seed transaction commits")
	case <-time.After(5 * time.Second):
		t.Fatal("guard acquisition did not complete after the seed transaction committed")
	}
}

func TestPGGuard_VerifyFailsWhenSessionDies(t *testing.T) {
	db := newPGDB(t)

	guard, err := AcquireGuard(context.Background(), db)
	require.NoError(t, err)
	defer func() { _ = guard.Release() }()

	require.NoError(t, guard.Verify(context.Background()),
		"verify must pass while the lock is held")

	// Kill the guard's session from another connection, simulating a
	// database-side session drop (restart, failover, manual termination).
	// For bigint-form advisory keys Postgres splits the key into classid
	// (high 32 bits) and objid (low 32 bits), hence the column casts.
	require.NoError(t, db.Exec(
		`SELECT pg_terminate_backend(pid) FROM pg_locks
		 WHERE locktype = 'advisory'
		   AND classid::bigint = $1 AND objid::bigint = $2
		   AND granted AND mode = 'ExclusiveLock'
		   AND pid <> pg_backend_pid()`,
		guardLockKey>>32, guardLockKey&0xFFFFFFFF,
	).Error)

	// pg_terminate_backend is asynchronous; poll until the loss is visible.
	require.Eventually(t, func() bool {
		return guard.Verify(context.Background()) != nil
	}, 10*time.Second, 50*time.Millisecond,
		"verify must fail closed after the lock-bearing session dies")

	// The lock is gone, so policy mutation is possible again.
	resetRules(t, db)
	require.NoError(t, Seed(context.Background(), newPGENforcer(t, db), db))
}

func TestPGGuard_ReleaseAfterSessionDeathDoesNotHang(t *testing.T) {
	db := newPGDB(t)

	guard, err := AcquireGuard(context.Background(), db)
	require.NoError(t, err)

	// Kill the guard's session: Release must report the unlock failure and
	// finish promptly instead of hanging process exit on a dead connection.
	require.NoError(t, db.Exec(
		`SELECT pg_terminate_backend(pid) FROM pg_locks
		 WHERE locktype = 'advisory'
		   AND classid::bigint = $1 AND objid::bigint = $2
		   AND granted AND pid <> pg_backend_pid()`,
		guardLockKey>>32, guardLockKey&0xFFFFFFFF,
	).Error)

	start := time.Now()
	err = guard.Release()
	require.Error(t, err, "unlocking a dead session must be reported")
	assert.Contains(t, err.Error(), "failed to unlock policy guard")
	assert.Less(t, time.Since(start), releaseUnlockTimeout+time.Second,
		"release must not hang on a dead connection")

	// The lock is gone either way; policy mutation is possible again.
	resetRules(t, db)
	require.NoError(t, Seed(context.Background(), newPGENforcer(t, db), db))
}

func TestPGGuard_ReleasedOnClose(t *testing.T) {
	db := newPGDB(t)

	guard, err := AcquireGuard(context.Background(), db)
	require.NoError(t, err)
	_ = guard.Release()

	// Regression: the pinned connection returns to the pool and stays open,
	// so the session-level lock must be released explicitly, not by closing.
	require.Eventually(t, func() bool {
		var held int64
		require.NoError(t, db.Raw(
			`SELECT count(*) FROM pg_locks
			 WHERE locktype = 'advisory' AND classid::bigint = $1 AND objid::bigint = $2`,
			guardLockKey>>32, guardLockKey&0xFFFFFFFF,
		).Scan(&held).Error)
		return held == 0
	}, 5*time.Second, 50*time.Millisecond, "guard release must drop the session-level lock")

	require.NoError(t, db.Transaction(func(tx *gorm.DB) error {
		return tx.Exec("SELECT pg_try_advisory_xact_lock(?)", guardLockKey).Error
	}), "guard release must make the key available")
}

func TestPGGuard_SecondServeBlocksUntilFirstReleases(t *testing.T) {
	db := newPGDB(t)

	first, err := AcquireGuard(context.Background(), db)
	require.NoError(t, err)

	var secondAcquired atomic.Bool
	secondErr := make(chan error, 1)
	go func() {
		second, err := AcquireGuard(context.Background(), db)
		if err == nil {
			defer func() { _ = second.Release() }()
		}
		secondAcquired.Store(err == nil)
		secondErr <- err
	}()

	// Exclusive guard: a second serve process must not be able to serve
	// against the same database (split-brain fails closed).
	time.Sleep(100 * time.Millisecond)
	assert.False(t, secondAcquired.Load(),
		"a second serve process must block while the first holds the guard")

	_ = first.Release()

	select {
	case err := <-secondErr:
		require.NoError(t, err, "second guard must be acquirable once the first releases")
	case <-time.After(5 * time.Second):
		t.Fatal("second guard acquisition did not complete after the first released")
	}
}

func TestPGGuard_AcquireHonoursContextDeadline(t *testing.T) {
	db := newPGDB(t)

	first, err := AcquireGuard(context.Background(), db)
	require.NoError(t, err)
	defer func() { _ = first.Release() }()

	// The blocking wait must be bounded by the caller's context.
	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer cancel()
	start := time.Now()
	_, err = AcquireGuard(ctx, db)
	require.Error(t, err, "acquisition must fail when the context deadline passes while blocked")
	assert.Less(t, time.Since(start), 5*time.Second, "the wait must not outlive the context")

	require.NoError(t, first.Verify(context.Background()),
		"the aborted wait must not affect the lock held by the first serve process")
}

func TestPGSeed_FailsClosedWhileAnotherSeedHoldsGuard(t *testing.T) {
	db := newPGDB(t)
	resetRules(t, db)

	release := make(chan struct{})
	seedDone, holding := holdGuardKey(t, db, release)
	<-holding

	enforcer := newPGENforcer(t, db)
	err := Seed(context.Background(), enforcer, db)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "serve process holds the policy guard")

	close(release)
	require.NoError(t, <-seedDone)
}
