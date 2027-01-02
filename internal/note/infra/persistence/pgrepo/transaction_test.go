package pgrepo

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/notopia-uit/notopia/internal/note/domain"
	"github.com/stretchr/testify/require"
)

type testPublisherFactory struct {
	err error
	tx  pgx.Tx
}

func (f *testPublisherFactory) Create(_ context.Context, tx pgx.Tx) (Publisher, error) {
	f.tx = tx
	return nil, f.err
}

func TestTransactionsReleaseConnections(t *testing.T) {
	dsn := os.Getenv("NOTOPIA_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("NOTOPIA_TEST_DATABASE_URL is not set")
	}

	ctx := context.Background()
	config, err := pgxpool.ParseConfig(dsn)
	require.NoError(t, err)
	config.MaxConns = 1
	pool, err := pgxpool.NewWithConfig(ctx, config)
	require.NoError(t, err)
	t.Cleanup(pool.Close)

	for _, owner := range []string{"run in tx", "unit of work"} {
		for _, scenario := range []string{"error", "canceled", "panic", "success", "publisher error"} {
			t.Run(owner+"/"+scenario, func(t *testing.T) {
				ctx, cancel := context.WithCancel(context.Background())
				defer cancel()
				expected := errors.New("callback failed")
				factory := &testPublisherFactory{}
				if scenario == "publisher error" {
					factory.err = expected
				}
				callback := func() error {
					switch scenario {
					case "error":
						_, err := factory.tx.Exec(ctx, "SELECT 1 / 0")
						require.Error(t, err)
						return expected
					case "canceled":
						cancel()
						return expected
					case "panic":
						panic(expected)
					default:
						return nil
					}
				}
				run := func() error {
					if owner == "run in tx" {
						return NewRunInTx(factory).Execute(ctx, &runInTxParams{
							pgxPool: pool,
						}, func(*RunInTxFnParams) error { return callback() })
					}
					return NewUnitOfWork(pool, factory, nil).Execute(ctx, func(domain.RepoRegistry) error {
						return callback()
					})
				}
				if scenario == "panic" {
					require.PanicsWithValue(t, expected, func() { _ = run() })
				} else if scenario == "success" {
					require.NoError(t, run())
				} else if scenario == "publisher error" {
					require.Error(t, run())
				} else {
					require.ErrorIs(t, run(), expected)
				}

				checkCtx, checkCancel := context.WithTimeout(context.Background(), time.Second)
				defer checkCancel()
				var value int
				require.NoError(t, pool.QueryRow(checkCtx, "SELECT 1").Scan(&value))
				require.Equal(t, 1, value)
			})
		}
	}
}
