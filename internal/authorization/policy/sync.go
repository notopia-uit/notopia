package policy

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"github.com/casbin/casbin/v3"
	"github.com/casbin/casbin/v3/model"
	gormadapter "github.com/casbin/gorm-adapter/v3"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// advisoryLockKey identifies authorization policy synchronization in Postgres
// advisory locking. Keep it unique across services that use advisory locks.
const advisoryLockKey int64 = 0x617574687A // "authz"

// ptypeSync describes how one policy type is reconciled against the CSV.
type ptypeSync struct {
	ptype string
	// exact removes database rules not present in the CSV, and duplicate
	// copies, so the database ends up with exactly the CSV rules. `g` rows
	// are runtime memberships and are always add-only.
	exact bool
}

var (
	seedSync = []ptypeSync{
		{ptype: "p", exact: true},
		{ptype: "g2", exact: true},
		{ptype: "g", exact: false},
	}
	fixtureSync = []ptypeSync{
		{ptype: "p", exact: false},
		{ptype: "g2", exact: false},
		{ptype: "g", exact: false},
	}
)

// syncRules reconciles the casbin_rule table with csv in a single transaction:
// either all changes commit or none do. Exact ptypes end up with precisely the
// CSV rules (missing rows inserted, stale rows and duplicates deleted), other
// ptypes only get missing rows added. On Postgres, a transaction-scoped
// advisory lock serializes concurrent runs across processes and pods; on
// failure the transaction rolls back and the error is returned.
func syncRules(ctx context.Context, db *gorm.DB, csv string, syncs []ptypeSync) error {
	desired, err := parsePolicyCSV(csv)
	if err != nil {
		return err
	}

	desiredByType := make(map[string][][]string, len(syncs))
	for _, s := range syncs {
		rules, err := desiredRules(desired, s.ptype)
		if err != nil {
			return err
		}
		for _, rule := range rules {
			if len(rule) > 6 {
				return fmt.Errorf("rule %v exceeds the 6 field limit of casbin_rule", rule)
			}
		}
		desiredByType[s.ptype] = dedupeRules(rules)
	}

	ptypes := make([]string, len(syncs))
	for i, s := range syncs {
		ptypes[i] = s.ptype
	}

	return db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := lockAdvisory(tx); err != nil {
			return err
		}
		if err := lockGuardExclusive(tx); err != nil {
			return err
		}

		rows, err := readRules(tx, ptypes)
		if err != nil {
			return err
		}
		rowsByType := map[string][]gormadapter.CasbinRule{}
		for _, row := range rows {
			rowsByType[row.Ptype] = append(rowsByType[row.Ptype], row)
		}

		var deleteIDs []uint
		var inserts []gormadapter.CasbinRule
		for _, s := range syncs {
			dels, missing := planRules(rowsByType[s.ptype], desiredByType[s.ptype], s.exact)
			deleteIDs = append(deleteIDs, dels...)
			for _, rule := range missing {
				inserts = append(inserts, ruleRow(s.ptype, rule))
			}
		}

		if len(deleteIDs) > 0 {
			if err := tx.Where("id IN ?", deleteIDs).Delete(&gormadapter.CasbinRule{}).Error; err != nil {
				return fmt.Errorf("failed to delete stale rules: %w", err)
			}
		}
		if len(inserts) > 0 {
			if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&inserts).Error; err != nil {
				return fmt.Errorf("failed to insert missing rules: %w", err)
			}
		}

		return verifyExact(tx, syncs, desiredByType)
	})
}

// verifyExact re-reads the table inside the transaction and fails (rolling
// back everything) unless every exact ptype now holds each desired rule
// exactly once and nothing else.
func verifyExact(tx *gorm.DB, syncs []ptypeSync, desiredByType map[string][][]string) error {
	exactSyncs := make([]ptypeSync, 0, len(syncs))
	for _, s := range syncs {
		if s.exact {
			exactSyncs = append(exactSyncs, s)
		}
	}
	if len(exactSyncs) == 0 {
		return nil
	}
	ptypes := make([]string, len(exactSyncs))
	for i, s := range exactSyncs {
		ptypes[i] = s.ptype
	}

	rows, err := readRules(tx, ptypes)
	if err != nil {
		return err
	}

	seen := make(map[string]int, len(rows))
	for _, row := range rows {
		seen[ruleKey(append([]string{row.Ptype}, rowRule(row)...))]++
	}
	for _, s := range exactSyncs {
		for _, rule := range desiredByType[s.ptype] {
			if n := seen[ruleKey(append([]string{s.ptype}, rule...))]; n != 1 {
				return fmt.Errorf("verification failed: %s rule %v persisted %d times, expected exactly once", s.ptype, rule, n)
			}
		}
	}
	desiredKeys := make(map[string]struct{})
	for _, s := range exactSyncs {
		for _, rule := range desiredByType[s.ptype] {
			desiredKeys[ruleKey(append([]string{s.ptype}, rule...))] = struct{}{}
		}
	}
	for _, row := range rows {
		key := ruleKey(append([]string{row.Ptype}, rowRule(row)...))
		if _, wanted := desiredKeys[key]; !wanted {
			return fmt.Errorf("verification failed: unexpected %s rule %v still present", row.Ptype, rowRule(row))
		}
	}
	return nil
}

func desiredRules(m model.Model, ptype string) ([][]string, error) {
	if ptype == "p" {
		return m.GetPolicy("p", "p")
	}
	return m.GetPolicy("g", ptype)
}

func readRules(tx *gorm.DB, ptypes []string) ([]gormadapter.CasbinRule, error) {
	var rows []gormadapter.CasbinRule
	if err := tx.Where("ptype IN ?", ptypes).Find(&rows).Error; err != nil {
		return nil, fmt.Errorf("failed to read casbin rules: %w", err)
	}
	return rows, nil
}

// planRules returns the row IDs to delete and the desired rules missing from
// the database. With exact, rows whose rule is not desired are deleted and
// duplicate copies of a desired rule are reduced to one.
func planRules(rows []gormadapter.CasbinRule, desired [][]string, exact bool) (deleteIDs []uint, missing [][]string) {
	desiredKeys := make(map[string]struct{}, len(desired))
	for _, rule := range desired {
		desiredKeys[ruleKey(rule)] = struct{}{}
	}

	seen := make(map[string]struct{}, len(rows))
	for _, row := range rows {
		key := ruleKey(rowRule(row))
		if exact {
			if _, wanted := desiredKeys[key]; !wanted {
				deleteIDs = append(deleteIDs, row.ID)
				continue
			}
			if _, dup := seen[key]; dup {
				deleteIDs = append(deleteIDs, row.ID)
				continue
			}
		}
		seen[key] = struct{}{}
	}
	for _, rule := range desired {
		if _, ok := seen[ruleKey(rule)]; !ok {
			missing = append(missing, rule)
		}
	}
	return deleteIDs, missing
}

func dedupeRules(rules [][]string) [][]string {
	result := make([][]string, 0, len(rules))
	for _, rule := range rules {
		if slices.ContainsFunc(result, func(r []string) bool { return slices.Equal(r, rule) }) {
			continue
		}
		result = append(result, rule)
	}
	return result
}

// rowRule converts a stored row back to its rule, dropping the trailing empty
// fields the adapter writes for unused positions.
func rowRule(row gormadapter.CasbinRule) []string {
	fields := []string{row.V0, row.V1, row.V2, row.V3, row.V4, row.V5}
	for len(fields) > 0 && fields[len(fields)-1] == "" {
		fields = fields[:len(fields)-1]
	}
	return fields
}

func ruleRow(ptype string, rule []string) gormadapter.CasbinRule {
	row := gormadapter.CasbinRule{Ptype: ptype}
	for i, v := range rule {
		switch i {
		case 0:
			row.V0 = v
		case 1:
			row.V1 = v
		case 2:
			row.V2 = v
		case 3:
			row.V3 = v
		case 4:
			row.V4 = v
		case 5:
			row.V5 = v
		}
	}
	return row
}

func ruleKey(rule []string) string {
	return strings.Join(rule, "\x1f")
}

// lockAdvisory serializes policy sync across processes and pods on Postgres.
// The lock is transaction-scoped: released on commit or rollback, so a crashed
// process never leaves the lock behind. Other dialects (sqlite in tests) are
// single-writer and need no lock; anything unknown fails closed.
func lockAdvisory(tx *gorm.DB) error {
	switch tx.Name() {
	case "postgres":
	case "sqlite":
		return nil
	default:
		return fmt.Errorf("unsupported database dialect %q for policy sync", tx.Name())
	}
	if err := tx.Exec("SELECT pg_advisory_xact_lock(?)", advisoryLockKey).Error; err != nil {
		return fmt.Errorf("failed to acquire policy sync lock: %w", err)
	}
	return nil
}

// lockGuardExclusive fails closed when a serve process holds the exclusive
// policy guard: mutating the policy matrix while a service is running would
// leave those pods with a stale in-memory copy until restart.
func lockGuardExclusive(tx *gorm.DB) error {
	if tx.Name() != "postgres" {
		return nil
	}
	var locked bool
	if err := tx.Raw("SELECT pg_try_advisory_xact_lock(?)", guardLockKey).Scan(&locked).Error; err != nil {
		return fmt.Errorf("failed to check the policy guard lock: %w", err)
	}
	if !locked {
		return fmt.Errorf("an authorization serve process holds the policy guard; stop all serve processes before seeding")
	}
	return nil
}

// reloadEnforcer refreshes the in-memory policy from the database so callers
// (tests, seed CLIs) observe the persisted state. Running service pods never
// call this: they pick up a new matrix on restart.
func reloadEnforcer(ctx context.Context, e *casbin.TransactionalEnforcer) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := e.LoadPolicy(); err != nil {
		return fmt.Errorf("failed to reload policy from database: %w", err)
	}
	return nil
}
