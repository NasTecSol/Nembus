// Localhost-only operator tool for v1 launch (harness). Not part of deployable cloud-server image.
// Refuses non-localhost MASTER_DB_URL. See scripts/v1-publish-demo-retail.sh
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/tenantcatalog"
	"github.com/NasTecSol/nembus-core/tenantprovision"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/joho/godotenv"
)

func main() {
	publish := flag.Bool("publish", false, "Publish canonical Go catalog release & templates into master DB")
	seedMaster := flag.Bool("seed-master", false, "Alias for -publish")
	tenants := flag.String("tenants", "", "Comma-separated demo-* slugs to provision")
	verifySlug := flag.String("verify", "", "Verify a provisioned tenant slug and emit JSON report")
	resetSlug := flag.String("reset", "", "Reset and drop DB for a demo-* slug tracked in provision_jobs")
	dryRunSlug := flag.String("upgrade-dry-run", "", "Run catalog upgrade dry-run for a tenant slug")
	migrations := flag.String("migrations", "", "Atlas migrations directory")
	flag.Parse()

	_ = godotenv.Load(".env")
	masterURL := os.Getenv("MASTER_DB_URL")
	if masterURL == "" {
		log.Fatal("MASTER_DB_URL required")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, masterURL)
	if err != nil {
		log.Fatal(tenantprovision.SanitizeError(err))
	}
	defer pool.Close()

	if err := tenantprovision.ValidateLocalhostPool(pool); err != nil {
		log.Fatalf("REFUSED: %v", err)
	}
	fmt.Printf("Connected to localhost master DB: host=%s db=%s\n", pool.Config().ConnConfig.Host, pool.Config().ConnConfig.Database)

	repo := repository.New(pool)
	migDir := *migrations
	if migDir == "" {
		wd, _ := os.Getwd()
		candidates := []string{
			filepath.Join(wd, "packages", "core", "db", "migrations"),
			filepath.Join(wd, "..", "..", "packages", "core", "db", "migrations"),
			filepath.Join(wd, "..", "packages", "core", "db", "migrations"),
		}
		for _, c := range candidates {
			if st, err := os.Stat(c); err == nil && st.IsDir() {
				migDir, _ = filepath.Abs(c)
				break
			}
		}
	}
	if migDir != "" {
		migDir, _ = filepath.Abs(migDir)
	}

	svc := &tenantprovision.Service{
		MasterPool:    pool,
		MasterRepo:    repo,
		MigrationsDir: migDir,
	}

	if *publish || *seedMaster {
		rel, err := svc.PublishRelease(ctx, "harness-cli-publish")
		if err != nil {
			log.Fatalf("publish release: %v", err)
		}
		b, _ := json.MarshalIndent(rel, "", "  ")
		fmt.Println(string(b))
	}

	if *resetSlug != "" {
		if err := tenantprovision.ValidateDemoSlug(*resetSlug); err != nil {
			log.Fatalf("reset refused: %v", err)
		}
		var jobID string
		err := pool.QueryRow(ctx, `SELECT id::text FROM provision_jobs WHERE slug = $1 ORDER BY created_at DESC LIMIT 1`, *resetSlug).Scan(&jobID)
		if err != nil {
			log.Fatalf("no provision_job found for %s: %v", *resetSlug, err)
		}
		if err := svc.ResetJob(ctx, jobID); err != nil {
			log.Fatalf("reset %s: %v", *resetSlug, err)
		}
		fmt.Printf("RESET OK slug=%s job=%s\n", *resetSlug, jobID)
		return
	}

	if *verifySlug != "" {
		rep, err := svc.VerifyTenant(ctx, *verifySlug)
		if err != nil {
			log.Fatalf("verify %s: %v", *verifySlug, err)
		}
		b, _ := json.MarshalIndent(rep, "", "  ")
		fmt.Println(string(b))
		if !rep.Passed {
			os.Exit(1)
		}
		return
	}

	if *dryRunSlug != "" {
		rep, err := svc.UpgradeDryRun(ctx, *dryRunSlug)
		if err != nil {
			log.Fatalf("upgrade-dry-run %s: %v", *dryRunSlug, err)
		}
		b, _ := json.MarshalIndent(rep, "", "  ")
		fmt.Println(string(b))
		return
	}

	if strings.TrimSpace(*tenants) == "" {
		return
	}

	specs := map[string]struct {
		profile   tenantcatalog.ProfileCode
		zatca     bool
		zatcaMode string
		sap       bool
		zk        bool
		store     string
	}{
		"demo-retail":    {tenantcatalog.ProfileRetail, false, "disabled", false, false, "retail"},
		"demo-coffee":    {tenantcatalog.ProfileCoffee, false, "disabled", false, false, "coffee_shop"},
		"demo-wholesale": {tenantcatalog.ProfileWholesale, false, "disabled", true, false, "wholesale"},
		"demo-zatca":     {tenantcatalog.ProfileEnterprise, true, "simulation", true, true, "retail"},
		"demo-atelier":   {tenantcatalog.ProfileApparelBespokeAtelier, false, "disabled", false, false, "retail"},
		"demo-sme-retail":{tenantcatalog.ProfileSMERetail, false, "disabled", false, false, "retail"},
	}

	for _, rawSlug := range strings.Split(*tenants, ",") {
		slug := strings.ToLower(strings.TrimSpace(rawSlug))
		if slug == "" {
			continue
		}
		if err := tenantprovision.ValidateDemoSlug(slug); err != nil {
			log.Fatalf("REFUSED slug %q: %v", slug, err)
		}
		sp, ok := specs[slug]
		if !ok {
			sp = specs["demo-retail"]
		}
		name := strings.ReplaceAll(slug, "-", " ")
		storeIn := tenantprovision.StoreInput{Name: "Main Store", Code: "MAIN", StoreType: sp.store}
		if sp.sap {
			storeIn.SAP = &tenantprovision.SAPStoreMapping{
				Warehouse: "WH-MAIN", TaxCode: "VAT15", CustomerCode: "WALK-IN", Series: "POS-MAIN",
			}
		}
		res, err := svc.Provision(ctx, tenantprovision.Request{
			TenantName: name, Slug: slug, Profile: sp.profile,
			OrganizationName: name + " Org",
			OrganizationCode: strings.ToUpper(strings.ReplaceAll(slug, "-", "_")),
			CurrencyCode: "SAR", Timezone: "Asia/Riyadh",
			Stores: []tenantprovision.StoreInput{storeIn},
			AdminUsername: "admin", AdminEmail: "admin@" + slug + ".nembus.local",
			EnableSAP: sp.sap, EnableZATCA: sp.zatca, ZATCAMode: sp.zatcaMode, EnableZK: sp.zk,
			PolicyPreset: "standard",
		})
		if err != nil {
			log.Fatalf("provision %s: %v", slug, err)
		}
		fmt.Printf("OK slug=%s db=%s org=%d admin_id=%d catalog_v=%d hash=%s must_change_pw=%v\n",
			res.Slug, res.Database, res.OrganizationID, res.AdminUserID, res.CatalogVersion, res.CatalogHash[:12], res.MustChangePassword)
	}
}