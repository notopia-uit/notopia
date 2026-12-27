package policy

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"github.com/casbin/casbin/v3"
	"github.com/casbin/casbin/v3/model"
	"github.com/casbin/casbin/v3/persist"
	"gorm.io/gorm"
)

func parsePolicyCSV(csv string) (model.Model, error) {
	m, err := model.NewModelFromString(ModelConf)
	if err != nil {
		return nil, fmt.Errorf("failed to load Casbin model: %w", err)
	}

	for line := range strings.SplitSeq(csv, "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if err := persist.LoadPolicyLine(line, m); err != nil {
			return nil, fmt.Errorf("failed to parse policy line %q: %w", line, err)
		}
	}

	return m, nil
}

// Seed reconciles the database with policy.csv in a single transaction
// (syncRules) and reloads the enforcer from the database. `p` and `g2` rules
// are reconciled exactly: missing rows are added, stale rows and duplicates
// removed. `g` rows are runtime memberships and are never touched.
func Seed(ctx context.Context, e *casbin.TransactionalEnforcer, db *gorm.DB) error {
	if err := syncRules(ctx, db, CSV, seedSync); err != nil {
		return fmt.Errorf("failed to seed policies: %w", err)
	}
	return reloadEnforcer(ctx, e)
}

// LoadFixtures adds fixture memberships (policy_fixtures.csv) to the database
// in a single transaction. Add-only: existing rows, including runtime
// memberships, are preserved.
func LoadFixtures(ctx context.Context, e *casbin.TransactionalEnforcer, db *gorm.DB) error {
	if err := syncRules(ctx, db, FixturesCSV, fixtureSync); err != nil {
		return fmt.Errorf("failed to load fixture policies: %w", err)
	}
	return reloadEnforcer(ctx, e)
}

func rulesNotIn(rules, reference [][]string) [][]string {
	var result [][]string
	for _, rule := range rules {
		if !slices.ContainsFunc(reference, func(r []string) bool { return slices.Equal(r, rule) }) {
			result = append(result, rule)
		}
	}
	return result
}

// Drift is the difference between the embedded policy matrix and the enforcer.
type Drift struct {
	Missing    [][]string
	Unexpected [][]string
}

func (d Drift) IsEmpty() bool {
	return len(d.Missing) == 0 && len(d.Unexpected) == 0
}

// DetectDrift checks the enforcer's in-memory policy, which is loaded once at
// startup, so a seed applied afterwards is only picked up by a restart.
// Only `p` and `g2` rules can be unexpected, `g` rules are runtime memberships.
func DetectDrift(e *casbin.TransactionalEnforcer) (Drift, error) {
	desired, err := parsePolicyCSV(CSV)
	if err != nil {
		return Drift{}, err
	}

	var drift Drift

	policies, err := desired.GetPolicy("p", "p")
	if err != nil {
		return Drift{}, fmt.Errorf("failed to read p rules: %w", err)
	}

	current, err := e.GetPolicy()
	if err != nil {
		return Drift{}, fmt.Errorf("failed to read current p rules: %w", err)
	}
	for _, rule := range rulesNotIn(policies, current) {
		drift.Missing = append(drift.Missing, append([]string{"p"}, rule...))
	}
	for _, rule := range rulesNotIn(current, policies) {
		drift.Unexpected = append(drift.Unexpected, append([]string{"p"}, rule...))
	}

	rules, err := desired.GetPolicy("g", "g2")
	if err != nil {
		return Drift{}, fmt.Errorf("failed to read g2 rules: %w", err)
	}
	for _, rule := range rules {
		ok, err := e.HasNamedGroupingPolicy("g2", rule)
		if err != nil {
			return Drift{}, fmt.Errorf("failed to check g2 rule: %w", err)
		}
		if !ok {
			drift.Missing = append(drift.Missing, append([]string{"g2"}, rule...))
		}
	}

	currentG2, err := e.GetNamedGroupingPolicy("g2")
	if err != nil {
		return Drift{}, fmt.Errorf("failed to read current g2 rules: %w", err)
	}
	for _, rule := range rulesNotIn(currentG2, rules) {
		drift.Unexpected = append(drift.Unexpected, append([]string{"g2"}, rule...))
	}

	return drift, nil
}
