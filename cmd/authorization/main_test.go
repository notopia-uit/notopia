package main

import (
	"bytes"
	"context"
	"errors"
	"testing"

	"github.com/notopia-uit/notopia/pkg/common/cli"
	"github.com/spf13/cobra"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type fakeSeeder struct {
	ran    bool
	runErr error
}

func (f *fakeSeeder) Run(ctx context.Context) error {
	f.ran = true
	return f.runErr
}

func executeSeedAtomic(t *testing.T, inject cli.Injector[cli.Seeder], args ...string) error {
	t.Helper()
	root := &cobra.Command{SilenceUsage: true, SilenceErrors: true}
	root.AddCommand(newSeedAtomicCommand(inject))
	root.SetOut(&bytes.Buffer{})
	root.SetErr(&bytes.Buffer{})
	root.SetArgs(args)
	return root.ExecuteContext(context.Background())
}

func TestSeedAtomicRunsSeeder(t *testing.T) {
	seeder := &fakeSeeder{}
	err := executeSeedAtomic(t, func(context.Context) (cli.Seeder, func(), error) {
		return seeder, func() {}, nil
	}, "seed-atomic")
	require.NoError(t, err)
	assert.True(t, seeder.ran, "seed-atomic must run the seeder")
}

func TestSeedAtomicPropagatesSeederError(t *testing.T) {
	wantErr := errors.New("seed failed")
	err := executeSeedAtomic(t, func(context.Context) (cli.Seeder, func(), error) {
		return &fakeSeeder{runErr: wantErr}, func() {}, nil
	}, "seed-atomic")
	require.ErrorIs(t, err, wantErr)
}
