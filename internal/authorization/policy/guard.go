package policy

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	gormpostgres "gorm.io/driver/postgres"
	"gorm.io/gorm"
)

// guardLockKey is the advisory lock key for policy-matrix exclusion. Serve
// processes hold a session-level EXCLUSIVE lock for their whole lifetime: a
// single serve process per database is an explicit requirement, and the
// exclusive guard fails closed against split-brain instances serving divergent
// in-memory memberships. Policy mutations (seed, fixtures) try a
// transaction-level exclusive lock on the same key and fail while a serve
// process holds the guard. Keep the key unique across services that use
// advisory locks.
const guardLockKey int64 = 0x6775617264 // "guard"

// Guard is a session-level exclusive advisory lock held by a serve process for
// its lifetime, on a dedicated single-connection pool. Only one serve process
// can hold it per database; a second one blocks until the first releases (the
// caller's context bounds the wait). The connection is never returned to the
// shared pool, so it cannot keep holding the lock after Release, not even when
// the explicit unlock fails: closing the pool drops the physical connection,
// and a process exit closes the socket, which ends the server-side session and
// with it the lock.
type Guard struct {
	conn *sql.Conn
	db   *sql.DB
}

// AcquireGuard blocks until the exclusive guard lock is held on a dedicated
// connection. It waits while another serve process holds it (split-brain
// fails closed once the caller's context bounds the wait) and while a seed or
// fixtures transaction holds the exclusive lock, so a starting pod always
// observes a finished mutation. Context cancellation aborts the wait: pgx
// cancels the server-side query (or drops the connection), and the pending
// lock request dies with the aborted statement.
func AcquireGuard(ctx context.Context, db *gorm.DB) (*Guard, error) {
	dialector, ok := db.Dialector.(*gormpostgres.Dialector)
	if !ok || dialector.Config == nil || db.Name() != "postgres" {
		return nil, fmt.Errorf("policy guard requires the gorm PostgreSQL dialector, got %q", db.Name())
	}
	// One physical connection owned by this guard for its lifetime.
	guardDB, err := sql.Open(dialector.DriverName, dialector.DSN)
	if err != nil {
		return nil, fmt.Errorf("failed to open policy guard connection: %w", err)
	}
	guardDB.SetMaxOpenConns(1)
	conn, err := guardDB.Conn(ctx)
	if err != nil {
		_ = guardDB.Close()
		return nil, fmt.Errorf("failed to reserve policy guard connection: %w", err)
	}
	if _, err := conn.ExecContext(ctx, "SELECT pg_advisory_lock($1)", guardLockKey); err != nil {
		_ = conn.Close()
		_ = guardDB.Close()
		return nil, fmt.Errorf("failed to acquire policy guard lock: %w", err)
	}
	return &Guard{conn: conn, db: guardDB}, nil
}

// Verify reports whether this process still holds the guard lock. The lock is
// released server-side when its session dies (database restart, connection
// drop, backend termination), so a failed Verify means another process could
// now mutate the policy matrix while this one serves: fail closed. Callers
// must bound the context: a connection stuck on a network partition would
// otherwise hang instead of reporting the loss. For bigint-form advisory keys
// Postgres splits the key into classid (high 32 bits) and objid (low 32
// bits), hence the column casts.
func (g *Guard) Verify(ctx context.Context) error {
	var held int
	if err := g.conn.QueryRowContext(
		ctx,
		`SELECT count(*) FROM pg_locks
		 WHERE locktype = 'advisory'
		   AND classid::bigint = $1 AND objid::bigint = $2
		   AND granted AND mode = 'ExclusiveLock'
		   AND pid = pg_backend_pid()`,
		guardLockKey>>32, guardLockKey&0xFFFFFFFF,
	).Scan(&held); err != nil {
		return fmt.Errorf("failed to verify policy guard lock: %w", err)
	}
	if held != 1 {
		return fmt.Errorf("policy guard lock is no longer held")
	}
	return nil
}

// releaseUnlockTimeout bounds the explicit unlock in Release so a connection
// stuck on a network partition cannot hang process exit; the physical close
// below ends the session (and the lock) regardless.
const releaseUnlockTimeout = 3 * time.Second

// Release drops the lock explicitly (the connection leaves the pool open, so
// closing it alone would keep the session and lock alive) and then destroys
// the dedicated connection. Unlock failures cannot leak the lock into a pool:
// the physical connection is closed regardless, and a failing unlock means a
// failing connection whose session ends with it. The unlock error is returned
// for logging; it does not prevent the close.
func (g *Guard) Release() error {
	ctx, cancel := context.WithTimeout(context.Background(), releaseUnlockTimeout)
	defer cancel()
	_, unlockErr := g.conn.ExecContext(ctx, "SELECT pg_advisory_unlock($1)", guardLockKey)
	closeConnErr := g.conn.Close()
	closeDBErr := g.db.Close()
	if unlockErr != nil {
		return fmt.Errorf("failed to unlock policy guard: %w", unlockErr)
	}
	if closeConnErr != nil || closeDBErr != nil {
		return fmt.Errorf("failed to close policy guard connection: %w", errors.Join(closeConnErr, closeDBErr))
	}
	return nil
}
