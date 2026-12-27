package main

import (
	"github.com/notopia-uit/notopia/pkg/common/cli"
	"github.com/spf13/cobra"
)

func main() {
	cli.Execute(newRoot())
}

func newRoot() *cobra.Command {
	return cli.NewRoot(ServiceName, "NOTOPIA_AUTHORIZATION_LOG_LEVEL",
		cli.NewServeCommand(InitializeServer),
		cli.NewSeedCommand(InitializeSeeder),
		newSeedAtomicCommand(InitializeSeeder),
	)
}

// The separate name prevents the chart from silently running an old seeder.
func newSeedAtomicCommand(inject cli.Injector[cli.Seeder]) *cobra.Command {
	cmd := cli.NewSeedCommand(inject)
	cmd.Use = "seed-atomic"
	return cmd
}
