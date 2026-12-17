package main

import (
	"context"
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
	seedMaster := flag.Bool("seed-master", false, "Seed golden catalog into master DB")
	tenants := flag.String("tenants", "demo-retail,demo-coffee,demo-wholesale,demo-zatca", "Comma-separated slugs to provision")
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
		log.Fatal(err)
	}
	defer pool.Close()
	repo := repository.New(pool)

	migDir := *migrations
	if migDir == "" {
		wd, _ := os.Getwd()
		migDir = filepath.Join(wd, "..", "..", "..", "packages", "core", "db", "migrations")
	}
	migDir, _ = filepath.Abs(migDir)

	svc := &tenantprovision.Service{
		MasterPool:    pool,
		MasterRepo:    repo,
		MigrationsDir: migDir,
	}

	if *seedMaster {
		if err := svc.SeedMasterGoldenCatalog(ctx); err != nil {
			log.Fatalf("seed master: %v", err)
		}
		log.Println("master golden catalog seeded")
	}

	specs := []struct {
		slug    string
		profile tenantcatalog.ProfileCode
		zatca   bool
		sap     bool
		store   string
	}{
		{"demo-retail", tenantcatalog.ProfileRetail, false, false, "retail"},
		{"demo-coffee", tenantcatalog.ProfileCoffee, false, false, "coffee_shop"},
		{"demo-wholesale", tenantcatalog.ProfileWholesale, false, true, "wholesale"},
		{"demo-zatca", tenantcatalog.ProfileEnterprise, true, false, "retail"},
	}

	want := map[string]struct{}{}
	for _, s := range strings.Split(*tenants, ",") {
		want[strings.TrimSpace(s)] = struct{}{}
	}

	for _, sp := range specs {
		if len(want) > 0 {
			if _, ok := want[sp.slug]; !ok {
				continue
			}
		}
		name := strings.ReplaceAll(sp.slug, "-", " ")
		res, err := svc.Provision(ctx, tenantprovision.Request{
			TenantName:       name,
			Slug:             sp.slug,
			Profile:          sp.profile,
			OrganizationName: name + " Org",
			OrganizationCode: strings.ToUpper(strings.ReplaceAll(sp.slug, "-", "_")),
			Stores: []tenantprovision.StoreInput{
				{Name: "Main", Code: "MAIN", StoreType: sp.store},
			},
			AdminUsername: "admin",
			AdminEmail:    "admin@" + sp.slug + ".nembus.local",
			AdminPassword: "ChangeMe!" + sp.slug,
			EnableSAP:     sp.sap,
			EnableZATCA:   sp.zatca,
		})
		if err != nil {
			log.Printf("provision %s: %v", sp.slug, err)
			continue
		}
		fmt.Printf("OK %s db=%s org=%d user=%d\n", res.Slug, res.Database, res.OrganizationID, res.AdminUserID)
	}
}