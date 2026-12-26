# Tier 0 Go Architecture & Security Scan

- **Timestamp:** `2026-12-26T18:06:44Z`
- **Repo:** `/Users/nastecsol/Development/harness/worktrees/sprint-sync-17-12-2026`
- **Target:** `packages/core, packages/sap, apps/*`
- **Files scanned:** `862` · **Findings:** `1153` (high=`1153`, medium=`0`, low=`0`)

## Counts by Rule
| Rule | Category | Count |
| :--- | :--- | :---: |
| `route-missing-auth-or-rbac` | security | 654 |
| `set-repository-race` | concurrency | 497 |
| `handler-raw-sql` | clean_arch | 1 |
| `hardcoded-secret` | security | 1 |

## Findings (Top 80 by Severity)

### [HIGH] `set-repository-race` — `packages/core/handler/approvals.go:53`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
  51 | 		return 0, 0, false
  52 | 	}
  53 | 	h.uc.SetRepository(repo)
  54 | 	return org, int32(n), true
  55 | }
```

### [HIGH] `set-repository-race` — `packages/core/handler/auth.go:55`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
  53 | 		return // Error already handled in getRepositoryFromContext
  54 | 	}
  55 | 	h.useCase.SetRepository(repo)
  56 | 
  57 | 	// Bind JSON input
```

### [HIGH] `set-repository-race` — `packages/core/handler/auth.go:103`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 101 | 		return
 102 | 	}
 103 | 	h.useCase.SetRepository(repo)
 104 | 
 105 | 	var req AuthorizeActionRequest
```

### [HIGH] `set-repository-race` — `packages/core/handler/auth.go:138`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 136 | 		return
 137 | 	}
 138 | 	h.useCase.SetRepository(repo)
 139 | 
 140 | 	var req struct {
```

### [HIGH] `set-repository-race` — `packages/core/handler/auth.go:172`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 170 | 		return
 171 | 	}
 172 | 	h.useCase.SetRepository(repo)
 173 | 
 174 | 	var req struct {
```

### [HIGH] `set-repository-race` — `packages/core/handler/biometric.go:55`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
  53 | 		return
  54 | 	}
  55 | 	h.useCase.SetRepository(repo)
  56 | 
  57 | 	actorID, ok := middleware.AbortUnlessBiometricEnrollPermission(c, repo)
```

### [HIGH] `set-repository-race` — `packages/core/handler/biometric.go:106`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 104 | 		return
 105 | 	}
 106 | 	h.useCase.SetRepository(repo)
 107 | 
 108 | 	userID, err := strconv.ParseInt(c.Param("id"), 10, 32)
```

### [HIGH] `set-repository-race` — `packages/core/handler/biometric.go:137`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 135 | 		return
 136 | 	}
 137 | 	h.useCase.SetRepository(repo)
 138 | 
 139 | 	if _, ok := middleware.AbortUnlessBiometricEnrollPermission(c, repo); !ok {
```

### [HIGH] `set-repository-race` — `packages/core/handler/bp_price_contract.go:56`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
  54 | 		return
  55 | 	}
  56 | 	h.useCase.SetRepository(repo)
  57 | 
  58 | 	var req CreateBPPriceContractRequest
```

### [HIGH] `set-repository-race` — `packages/core/handler/bp_price_contract.go:109`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 107 | 		return
 108 | 	}
 109 | 	h.useCase.SetRepository(repo)
 110 | 
 111 | 	idStr := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/bp_price_contract.go:139`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 137 | 		return
 138 | 	}
 139 | 	h.useCase.SetRepository(repo)
 140 | 
 141 | 	orgIDStr := c.Query("organization_id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/bp_price_contract.go:170`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 168 | 		return
 169 | 	}
 170 | 	h.useCase.SetRepository(repo)
 171 | 
 172 | 	partnerIDStr := c.Param("partner_id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/bp_price_contract.go:202`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 200 | 		return
 201 | 	}
 202 | 	h.useCase.SetRepository(repo)
 203 | 
 204 | 	partnerIDStr := c.Query("partner_id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/bp_price_contract.go:236`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 234 | 		return
 235 | 	}
 236 | 	h.useCase.SetRepository(repo)
 237 | 
 238 | 	idStr := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/bp_price_contract.go:289`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 287 | 		return
 288 | 	}
 289 | 	h.useCase.SetRepository(repo)
 290 | 
 291 | 	idStr := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/bp_price_contract.go:318`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 316 | 		return
 317 | 	}
 318 | 	h.useCase.SetRepository(repo)
 319 | 
 320 | 	idStr := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:58`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
  56 | 		return
  57 | 	}
  58 | 	h.useCase.SetRepository(repo)
  59 | 
  60 | 	var req struct {
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:96`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
  94 | 		return
  95 | 	}
  96 | 	h.useCase.SetRepository(repo)
  97 | 
  98 | 	var req struct {
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:131`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 129 | 		return
 130 | 	}
 131 | 	h.useCase.SetRepository(repo)
 132 | 
 133 | 	id := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:157`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 155 | 		return
 156 | 	}
 157 | 	h.useCase.SetRepository(repo)
 158 | 
 159 | 	code := c.Param("code")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:182`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 180 | 		return
 181 | 	}
 182 | 	h.useCase.SetRepository(repo)
 183 | 
 184 | 	resp := h.useCase.ListAllBrands(c.Request.Context())
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:206`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 204 | 		return
 205 | 	}
 206 | 	h.useCase.SetRepository(repo)
 207 | 
 208 | 	resp := h.useCase.ListActiveBrands(c.Request.Context())
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:232`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 230 | 		return
 231 | 	}
 232 | 	h.useCase.SetRepository(repo)
 233 | 
 234 | 	limitStr := c.DefaultQuery("limit", "10")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:264`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 262 | 		return
 263 | 	}
 264 | 	h.useCase.SetRepository(repo)
 265 | 
 266 | 	limitStr := c.DefaultQuery("limit", "10")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:294`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 292 | 		return
 293 | 	}
 294 | 	h.useCase.SetRepository(repo)
 295 | 
 296 | 	resp := h.useCase.CountBrands(c.Request.Context())
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:318`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 316 | 		return
 317 | 	}
 318 | 	h.useCase.SetRepository(repo)
 319 | 
 320 | 	resp := h.useCase.CountActiveBrands(c.Request.Context())
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:345`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 343 | 		return
 344 | 	}
 345 | 	h.useCase.SetRepository(repo)
 346 | 
 347 | 	searchTerm := c.Query("q")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:384`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 382 | 		return
 383 | 	}
 384 | 	h.useCase.SetRepository(repo)
 385 | 
 386 | 	searchTerm := c.Query("q")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:424`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 422 | 		return
 423 | 	}
 424 | 	h.useCase.SetRepository(repo)
 425 | 
 426 | 	id := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:465`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 463 | 		return
 464 | 	}
 465 | 	h.useCase.SetRepository(repo)
 466 | 
 467 | 	id := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:503`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 501 | 		return
 502 | 	}
 503 | 	h.useCase.SetRepository(repo)
 504 | 
 505 | 	id := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:541`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 539 | 		return
 540 | 	}
 541 | 	h.useCase.SetRepository(repo)
 542 | 
 543 | 	id := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:577`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 575 | 		return
 576 | 	}
 577 | 	h.useCase.SetRepository(repo)
 578 | 
 579 | 	id := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:603`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 601 | 		return
 602 | 	}
 603 | 	h.useCase.SetRepository(repo)
 604 | 
 605 | 	id := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:629`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 627 | 		return
 628 | 	}
 629 | 	h.useCase.SetRepository(repo)
 630 | 
 631 | 	id := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:656`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 654 | 		return
 655 | 	}
 656 | 	h.useCase.SetRepository(repo)
 657 | 
 658 | 	id := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:683`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 681 | 		return
 682 | 	}
 683 | 	h.useCase.SetRepository(repo)
 684 | 
 685 | 	code := c.Param("code")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:709`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 707 | 		return
 708 | 	}
 709 | 	h.useCase.SetRepository(repo)
 710 | 
 711 | 	id := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:734`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 732 | 		return
 733 | 	}
 734 | 	h.useCase.SetRepository(repo)
 735 | 
 736 | 	id := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:759`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 757 | 		return
 758 | 	}
 759 | 	h.useCase.SetRepository(repo)
 760 | 
 761 | 	code := c.Param("code")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:785`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 783 | 		return
 784 | 	}
 785 | 	h.useCase.SetRepository(repo)
 786 | 
 787 | 	id := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:810`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 808 | 		return
 809 | 	}
 810 | 	h.useCase.SetRepository(repo)
 811 | 
 812 | 	resp := h.useCase.ListBrandsWithProductCounts(c.Request.Context())
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:834`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 832 | 		return
 833 | 	}
 834 | 	h.useCase.SetRepository(repo)
 835 | 
 836 | 	resp := h.useCase.ListActiveBrandsWithProductCounts(c.Request.Context())
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:859`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 857 | 		return
 858 | 	}
 859 | 	h.useCase.SetRepository(repo)
 860 | 
 861 | 	limitStr := c.DefaultQuery("limit", "10")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:886`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 884 | 		return
 885 | 	}
 886 | 	h.useCase.SetRepository(repo)
 887 | 
 888 | 	resp := h.useCase.GetBrandsWithNoProducts(c.Request.Context())
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:910`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 908 | 		return
 909 | 	}
 910 | 	h.useCase.SetRepository(repo)
 911 | 
 912 | 	resp := h.useCase.GetInactiveBrandsWithActiveProducts(c.Request.Context())
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:936`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 934 | 		return
 935 | 	}
 936 | 	h.useCase.SetRepository(repo)
 937 | 
 938 | 	var req struct {
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:971`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 969 | 		return
 970 | 	}
 971 | 	h.useCase.SetRepository(repo)
 972 | 
 973 | 	var req struct {
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:1006`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
1004 | 		return
1005 | 	}
1006 | 	h.useCase.SetRepository(repo)
1007 | 
1008 | 	var req struct {
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:1040`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
1038 | 		return
1039 | 	}
1040 | 	h.useCase.SetRepository(repo)
1041 | 
1042 | 	daysStr := c.DefaultQuery("days", "7")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:1068`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
1066 | 		return
1067 | 	}
1068 | 	h.useCase.SetRepository(repo)
1069 | 
1070 | 	daysStr := c.DefaultQuery("days", "7")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:1098`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
1096 | 		return
1097 | 	}
1098 | 	h.useCase.SetRepository(repo)
1099 | 
1100 | 	startDateStr := c.Query("start_date")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:1145`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
1143 | 		return
1144 | 	}
1145 | 	h.useCase.SetRepository(repo)
1146 | 
1147 | 	id := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/brand.go:1176`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
1174 | 		return
1175 | 	}
1176 | 	h.useCase.SetRepository(repo)
1177 | 
1178 | 	activeOnlyStr := c.DefaultQuery("active_only", "false")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:55`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
  53 | 		return
  54 | 	}
  55 | 	h.useCase.SetRepository(repo)
  56 | 
  57 | 	var req CreateBusinessPartnerRequest
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:183`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 181 | 		return
 182 | 	}
 183 | 	h.useCase.SetRepository(repo)
 184 | 
 185 | 	idStr := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:213`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 211 | 		return
 212 | 	}
 213 | 	h.useCase.SetRepository(repo)
 214 | 
 215 | 	orgIDStr := c.Query("organization_id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:248`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 246 | 		return
 247 | 	}
 248 | 	h.useCase.SetRepository(repo)
 249 | 
 250 | 	orgIDStr := c.Query("organization_id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:282`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 280 | 		return
 281 | 	}
 282 | 	h.useCase.SetRepository(repo)
 283 | 
 284 | 	idStr := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:369`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 367 | 		return
 368 | 	}
 369 | 	h.useCase.SetRepository(repo)
 370 | 
 371 | 	idStr := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:394`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 392 | 		return
 393 | 	}
 394 | 	h.useCase.SetRepository(repo)
 395 | 
 396 | 	idStr := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:436`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 434 | 		return
 435 | 	}
 436 | 	h.useCase.SetRepository(repo)
 437 | 
 438 | 	partnerIDStr := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:500`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 498 | 		return
 499 | 	}
 500 | 	h.useCase.SetRepository(repo)
 501 | 
 502 | 	partnerIDStr := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:529`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 527 | 		return
 528 | 	}
 529 | 	h.useCase.SetRepository(repo)
 530 | 
 531 | 	addressIDStr := c.Param("addressId")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:559`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 557 | 		return
 558 | 	}
 559 | 	h.useCase.SetRepository(repo)
 560 | 
 561 | 	addressIDStr := c.Param("addressId")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:635`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 633 | 		return
 634 | 	}
 635 | 	h.useCase.SetRepository(repo)
 636 | 
 637 | 	addressIDStr := c.Param("addressId")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:664`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 662 | 		return
 663 | 	}
 664 | 	h.useCase.SetRepository(repo)
 665 | 
 666 | 	addressIDStr := c.Param("addressId")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:693`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 691 | 		return
 692 | 	}
 693 | 	h.useCase.SetRepository(repo)
 694 | 
 695 | 	var req CreatePartnerAddressDTO
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:760`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 758 | 		return
 759 | 	}
 760 | 	h.useCase.SetRepository(repo)
 761 | 
 762 | 	partnerIDStr := c.Query("partner_id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:793`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 791 | 		return
 792 | 	}
 793 | 	h.useCase.SetRepository(repo)
 794 | 
 795 | 	idStr := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:822`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 820 | 		return
 821 | 	}
 822 | 	h.useCase.SetRepository(repo)
 823 | 
 824 | 	idStr := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:897`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 895 | 		return
 896 | 	}
 897 | 	h.useCase.SetRepository(repo)
 898 | 
 899 | 	idStr := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:925`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 923 | 		return
 924 | 	}
 925 | 	h.useCase.SetRepository(repo)
 926 | 
 927 | 	idStr := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:956`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
 954 | 		return
 955 | 	}
 956 | 	h.useCase.SetRepository(repo)
 957 | 
 958 | 	partnerIDStr := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:1015`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
1013 | 		return
1014 | 	}
1015 | 	h.useCase.SetRepository(repo)
1016 | 
1017 | 	partnerIDStr := c.Param("id")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:1044`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
1042 | 		return
1043 | 	}
1044 | 	h.useCase.SetRepository(repo)
1045 | 
1046 | 	contactIDStr := c.Param("contactId")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:1074`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
1072 | 		return
1073 | 	}
1074 | 	h.useCase.SetRepository(repo)
1075 | 
1076 | 	contactIDStr := c.Param("contactId")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:1142`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
1140 | 		return
1141 | 	}
1142 | 	h.useCase.SetRepository(repo)
1143 | 
1144 | 	contactIDStr := c.Param("contactId")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:1171`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
1169 | 		return
1170 | 	}
1171 | 	h.useCase.SetRepository(repo)
1172 | 
1173 | 	contactIDStr := c.Param("contactId")
```

### [HIGH] `set-repository-race` — `packages/core/handler/business_partner.go:1200`
- Mutable `.SetRepository(...)` call in handler/usecase risks cross-tenant data race under concurrent requests.
```go
1198 | 		return
1199 | 	}
1200 | 	h.useCase.SetRepository(repo)
1201 | 
1202 | 	var req CreatePartnerContactDTO
```

_... 1073 more findings in `go-arch-scan.json`._
