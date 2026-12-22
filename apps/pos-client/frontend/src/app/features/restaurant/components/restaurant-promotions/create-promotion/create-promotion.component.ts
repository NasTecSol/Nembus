import { Component, OnInit, OnDestroy } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { HttpClient } from "@angular/common/http";
import { Router, ActivatedRoute, RouterModule } from "@angular/router";
import { TranslateModule, TranslateService } from "@ngx-translate/core";
import { Subscription, forkJoin, of, Observable } from "rxjs";
import { catchError, map, switchMap } from "rxjs/operators";
import { environment } from "../../../../../../environments/environment";
import {
  RestaurantApiService,
  MenuItem,
  MenuCategory
} from "../../../../../core/services/restaurant-api.service";
import { StoreService } from "../../../../../core/services/store.service";
import { AuthService } from "../../../../../core/services/auth.service";
import { ToastyService } from "../../../../../core/services/toasty.service";
import {
  RestaurantPromotion,
  PromotionFormState,
  TargetModifierGroup,
  TargetModifier
} from "../restaurant-promotion";

@Component({
  selector: "app-create-promotion",
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, RouterModule],
  templateUrl: "./create-promotion.component.html",
})
export class CreatePromotionComponent implements OnInit, OnDestroy {
  // Store & Context
  public storeId: number = 8;
  public currentStoreName: string = "Downtown Restaurant";
  private subscriptions: Subscription = new Subscription();

  // Mode and Tab State
  public isEditMode: boolean = false;
  public activeFormTab: "basics" | "rules" | "scope" | "schedule" = "basics";
  public saving: boolean = false;
  public loading: boolean = false;

  // Master Data
  public menuItems: MenuItem[] = [];
  public menuCategories: MenuCategory[] = [];
  public modifierGroupsCatalog: any[] = [];

  // Menu Item Details Tree Cache & State (/api/restaurant/menu-items/{id}/details)
  public menuItemDetailsCache: Record<number, any> = {};
  public activeModifierItemId: number | null = null;
  public isLoadingItemDetails: boolean = false;
  public selectedMenuItemToAdd: number | null = null;
  public selectedCategoryToAdd: number | null = null;

  // Constants
  public readonly allDaysOfWeek: string[] = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
  ];

  public readonly customerTypesList: { id: string; label: string; icon: string }[] = [
    { id: "dine_in", label: "Dine-In", icon: "table_restaurant" },
    { id: "takeaway", label: "Takeaway", icon: "takeout_dining" },
    { id: "online", label: "Online Order", icon: "language" },
    { id: "delivery", label: "Delivery", icon: "delivery_dining" },
  ];

  public readonly customerTiersList: { id: string; label: string; color: string }[] = [
    { id: "bronze", label: "Bronze Tier", color: "bg-amber-100 text-amber-800 border-amber-300" },
    { id: "silver", label: "Silver Tier", color: "bg-slate-200 text-slate-800 border-slate-300" },
    { id: "gold", label: "Gold Tier", color: "bg-yellow-100 text-yellow-800 border-yellow-300" },
    { id: "platinum", label: "Platinum Tier", color: "bg-indigo-100 text-indigo-800 border-indigo-300" },
  ];

  // Temporary modifier inputs for manual rules builder
  public newModifierGroupName: string = "";
  public newModifierGroupCode: string = "";
  public newModifierName: string = "";

  // The Active Promotion Form Model
  public form: PromotionFormState = this.getDefaultFormState();

  // Endpoint configuration for Restaurant Promotions
  private apiUrl: string = `${environment.baseUrl}/api/restaurant/promotions`;

  // Organization Currency (from organization response, fallback SAR)
  public currencyCode: string = localStorage.getItem('currency_code') || 'SAR';

  constructor(
    private http: HttpClient,
    private restaurantService: RestaurantApiService,
    private storeService: StoreService,
    private authService: AuthService,
    private toasty: ToastyService,
    private router: Router,
    private route: ActivatedRoute,
    private translate: TranslateService
  ) {}

  ngOnInit(): void {
    this.fetchOrganizationCurrency();
    // Subscribe to store context
    this.subscriptions.add(
      this.storeService.storeData$.subscribe((store: any) => {
        if (store && store.id) {
          this.storeId = Number(store.id);
          this.currentStoreName = store.name || "Downtown Restaurant";
        } else {
          const storedStoreId = localStorage.getItem("store_id");
          this.storeId = storedStoreId ? parseInt(storedStoreId, 10) : 6;
        }
        if (store?.organization_id) {
          this.fetchOrganizationCurrency(Number(store.organization_id));
        }
        this.form.store_id = this.storeId;
        this.loadCatalogData();
      })
    );

    // Handle route parameters and navigation state
    this.subscriptions.add(
      this.route.paramMap.subscribe((params) => {
        const routeId = params.get("id");
        if (routeId) {
          this.setupEditMode(Number(routeId));
        } else {
          this.route.queryParamMap.subscribe((queryParams) => {
            const queryId = queryParams.get("id");
            if (queryId) {
              this.setupEditMode(Number(queryId));
            } else {
              this.isEditMode = false;
              this.form = this.getDefaultFormState();
              this.form.store_id = this.storeId;
            }
          });
        }
      })
    );
  }

  /**
   * Fetch organization details to obtain currency_code from the organization response.
   */
  public fetchOrganizationCurrency(orgIdParam?: number): void {
    const orgId = orgIdParam || this.authService.getOrganizationId() || 1;
    this.http.get<any>(`${environment.baseUrl}/api/organizations/${orgId}`).subscribe({
      next: (res) => {
        let org = res?.data ?? res;
        if (Array.isArray(org) && org.length > 0) {
          org = org[0];
        }
        const code = org?.currency_code || org?.currency || org?.currencyCode;
        if (code) {
          this.currencyCode = String(code).trim().toUpperCase();
          localStorage.setItem('currency_code', this.currencyCode);
        }
      },
      error: () => {
        // Fallback: query /api/organizations list if single ID route differs
        this.http.get<any>(`${environment.baseUrl}/api/organizations`).subscribe({
          next: (res) => {
            let list: any[] = [];
            if (Array.isArray(res?.data)) list = res.data;
            else if (Array.isArray(res)) list = res;
            const match = list.find((o) => Number(o.id) === Number(orgId)) || list[0];
            const code = match?.currency_code || match?.currency || match?.currencyCode;
            if (code) {
              this.currencyCode = String(code).trim().toUpperCase();
              localStorage.setItem('currency_code', this.currencyCode);
            }
          },
          error: (err) => console.warn('Failed to load organization currency:', err)
        });
      }
    });
  }

  private handleCatalogError(label: string, err: unknown): Observable<any[]> {
    console.error(`Failed to load ${label} for promotion form`, err);
    if (!this.catalogLoadFailed) {
      this.catalogLoadFailed = true;
      this.toasty.error("Failed to load promotion catalog data. Please retry.");
    }
    return of([]);
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  private catalogLoadFailed = false;

  private loadCatalogData(): void {
    this.loading = true;
    this.catalogLoadFailed = false;
    forkJoin({
      items: this.restaurantService.getStoreMenu(this.storeId).pipe(catchError((err) => this.handleCatalogError('menu items', err))),
      categories: this.restaurantService.getMenuCategories(this.storeId).pipe(catchError((err) => this.handleCatalogError('categories', err))),
      modifiers: this.restaurantService.getModifierGroupsByStore(this.storeId).pipe(catchError((err) => this.handleCatalogError('modifier groups', err))),
    }).subscribe({
      next: (res) => {
        this.menuItems = res.items || [];
        this.menuCategories = res.categories || [];
        this.modifierGroupsCatalog = res.modifiers || [];
        this.loading = false;

        if (this.form.target_menu_item_ids && this.form.target_menu_item_ids.length > 0) {
          this.initModifierTreeForItem();
        }
      },
      error: () => {
        this.loading = false;
      }
    });
  }

  private setupEditMode(id: number): void {
    this.isEditMode = true;
    const historyPromo = history.state?.promo as RestaurantPromotion | undefined;
    if (historyPromo && (historyPromo.id === id || String(historyPromo.id) === String(id))) {
      this.form = this.mapPromoToFormState(historyPromo);
      this.initModifierTreeForItem();
      return;
    }

    // Fetch from API if not passed in navigation state
    this.http.get<any>(`${this.apiUrl}/${id}`).pipe(
      map((res) => (res?.data !== undefined ? res.data : res)),
      catchError((err) => {
        this.toasty.error(`Failed to load promotion #${id}`);
        return of(null);
      })
    ).subscribe((promo) => {
      if (promo) {
        this.form = this.mapPromoToFormState(promo);
        this.initModifierTreeForItem();
      }
    });
  }


  public cancelForm(): void {
    const currentUrl = this.router.url;
    if (currentUrl.includes("/catalog/promotion")) {
      const baseUrl = currentUrl.substring(0, currentUrl.indexOf("/catalog/promotion") + "/catalog/promotion".length);
      this.router.navigateByUrl(baseUrl);
    } else {
      this.router.navigate(["/backoffice/restaurant/catalog/promotion"]).catch(() => {
        this.router.navigate(["../"], { relativeTo: this.route });
      });
    }
  }

  // ═══════════════════════════════════════════════════════════════════════
  // MENU ITEM DETAILS TREE & MODIFIERS (/api/restaurant/menu-items/{id}/details)
  // ═══════════════════════════════════════════════════════════════════════

  public initModifierTreeForItem(): void {
    if (this.form.target_menu_item_ids && this.form.target_menu_item_ids.length > 0) {
      this.form.target_menu_item_ids.forEach((id) => this.loadMenuItemDetails(id));
      this.setActiveModifierItem(this.form.target_menu_item_ids[0]);
    } else if (this.menuItems && this.menuItems.length > 0) {
      this.setActiveModifierItem(this.menuItems[0].id);
    }
  }

  public setActiveModifierItem(itemId: number | null): void {
    if (!itemId) {
      this.activeModifierItemId = null;
      return;
    }
    this.activeModifierItemId = Number(itemId);
    if (!this.menuItemDetailsCache[this.activeModifierItemId]) {
      this.loadMenuItemDetails(this.activeModifierItemId);
    }
  }

  public loadMenuItemDetails(itemId: number): void {
    if (!itemId) return;
    if (this.menuItemDetailsCache[itemId]) return;
    this.isLoadingItemDetails = true;
    this.restaurantService.getMenuItemDetails(itemId).subscribe({
      next: (res: any) => {
        this.isLoadingItemDetails = false;
        const details = res?.data !== undefined ? res.data : res;
        if (details) {
          this.menuItemDetailsCache[itemId] = details;
        }
      },
      error: (err: any) => {
        console.error(`Error loading details tree for menu item ${itemId}:`, err);
        this.isLoadingItemDetails = false;
      }
    });
  }

  public getAvailableModifierGroupsForItem(itemId: number | null): TargetModifierGroup[] {
    if (!itemId || !this.menuItemDetailsCache[itemId]) return [];
    const details = this.menuItemDetailsCache[itemId];
    let rawGroups: any[] = [];
    if (details.modifier_groups && Array.isArray(details.modifier_groups) && details.modifier_groups.length > 0) {
      rawGroups = details.modifier_groups;
    } else if (details.modifiers && Array.isArray(details.modifiers) && details.modifiers.length > 0) {
      rawGroups = [{
        id: 1,
        name: "Item Modifiers",
        code: "ITEM_MODIFIERS",
        modifiers: details.modifiers
      }];
    }
    return this.normalizeModifierGroups(rawGroups);
  }

  private getGroupHashId(name: string): number {
    let hash = 0;
    const str = name.toLowerCase().trim();
    for (let i = 0; i < str.length; i++) {
      hash = (hash << 5) - hash + str.charCodeAt(i);
      hash |= 0;
    }
    return (Math.abs(hash) % 100000) + 1;
  }

  public normalizeModifierGroups(rawGroups: any[]): TargetModifierGroup[] {
    if (!Array.isArray(rawGroups)) return [];
    return rawGroups.map((g, idx) => {
      const rawMods = Array.isArray(g.modifiers)
        ? g.modifiers
        : (Array.isArray(g.options) ? g.options : []);

      const candidateId = [
        g.id,
        g.modifier_group_id,
        g.menu_modifier_group_id,
        g.group_id
      ].find((val) => val != null && !isNaN(Number(val)) && Number(val) > 0);

      const groupName = (g.name || g.group_name || `Modifier Group ${idx + 1}`).trim();
      const groupCode = (g.code || g.group_code || groupName.toUpperCase().replace(/\s+/g, "_")).trim();

      const catalogMatch = (this.modifierGroupsCatalog || []).find((cg: any) =>
        (cg.code && groupCode && String(cg.code).trim().toUpperCase() === groupCode.toUpperCase()) ||
        (cg.name && groupName && String(cg.name).trim().toLowerCase() === groupName.toLowerCase())
      );

      const resolvedId = candidateId != null
        ? Number(candidateId)
        : (catalogMatch && catalogMatch.id > 0 ? Number(catalogMatch.id) : this.getGroupHashId(groupName));

      return {
        id: resolvedId,
        name: groupName,
        code: groupCode,
        modifiers: rawMods.map((m: any, mIdx: number) => {
          const modCandidateId = [
            m.id,
            m.modifier_id,
            m.option_id
          ].find((val) => val != null && !isNaN(Number(val)) && Number(val) > 0);

          const modId = modCandidateId != null ? Number(modCandidateId) : (mIdx + 1);

          return {
            id: modId,
            modifier_name: m.modifier_name || m.name || `Option #${modId}`,
            price_adjustment: m.price_adjustment !== undefined ? m.price_adjustment : (m.price !== undefined ? m.price : (m.extra_price !== undefined ? m.extra_price : null))
          };
        })
      };
    });
  }

  public getModifierPriceBadge(mod: any): string | null {
    if (mod && mod.price_adjustment !== undefined && mod.price_adjustment !== null && String(mod.price_adjustment).trim() !== "") {
      const val = parseFloat(String(mod.price_adjustment));
      if (!isNaN(val)) {
        if (val > 0) return `+${this.currencyCode} ${val.toFixed(2)}`;
        if (val < 0) return `-${this.currencyCode} ${Math.abs(val).toFixed(2)}`;
        return "Free";
      }
    }
    return null;
  }

  public isSameModifierGroup(
    a?: { id?: number | null; code?: string | null; name?: string | null } | null,
    b?: { id?: number | null; code?: string | null; name?: string | null } | null
  ): boolean {
    if (!a || !b) return false;

    const nameA = (a.name || "").trim().toLowerCase();
    const nameB = (b.name || "").trim().toLowerCase();
    const codeA = (a.code || "").trim().toUpperCase();
    const codeB = (b.code || "").trim().toUpperCase();
    const genericCodes = new Set(["MOD_GROUP", "ITEM_MODIFIERS", "MODIFIERS", "DEFAULT"]);

    // 1. If names exist on both, they MUST match
    if (nameA && nameB) {
      return nameA === nameB;
    }

    // 2. If codes exist on both and are not generic placeholders, they MUST match
    if (codeA && codeB && !genericCodes.has(codeA) && !genericCodes.has(codeB)) {
      return codeA === codeB;
    }

    // 3. If names existed on both and didn't match, they are definitely NOT the same group
    if (nameA && nameB && nameA !== nameB) {
      return false;
    }

    // 4. Fallback only if names/codes were omitted on both: compare positive DB IDs
    const idA = Number(a.id);
    const idB = Number(b.id);
    if (!isNaN(idA) && idA > 0 && !isNaN(idB) && idB > 0) {
      return idA === idB;
    }

    return false;
  }

  public findTargetModifierGroup(
    group: TargetModifierGroup | { id?: number | null; code?: string | null; name?: string | null } | number | null | undefined
  ): TargetModifierGroup | undefined {
    if (group == null) return undefined;
    if (typeof group === "number") {
      const numId = Number(group);
      return this.form.target_modifier_groups.find((g) => Number(g.id) === numId);
    }
    return this.form.target_modifier_groups.find((g) => this.isSameModifierGroup(g, group));
  }

  public isModifierSelected(group: TargetModifierGroup | number, modifierId: number): boolean {
    const grp = this.findTargetModifierGroup(group);
    if (!grp || !Array.isArray(grp.modifiers)) return false;
    const targetModId = Number(modifierId);
    return grp.modifiers.some((m) => Number(m.id) === targetModId);
  }

  public toggleModifierSelection(group: TargetModifierGroup, modifier: { id: number; modifier_name: string }): void {
    let targetGroup = this.findTargetModifierGroup(group);
    if (!targetGroup) {
      targetGroup = {
        id: group.id,
        name: group.name,
        code: group.code || group.name.toUpperCase().replace(/\s+/g, "_"),
        modifiers: []
      };
      this.form.target_modifier_groups.push(targetGroup);
    }

    const modId = Number(modifier.id);
    const existingIdx = targetGroup.modifiers.findIndex((m) => Number(m.id) === modId);
    if (existingIdx > -1) {
      targetGroup.modifiers.splice(existingIdx, 1);
      if (targetGroup.modifiers.length === 0) {
        const grpIdx = this.form.target_modifier_groups.indexOf(targetGroup);
        if (grpIdx > -1) {
          this.form.target_modifier_groups.splice(grpIdx, 1);
        }
      }
    } else {
      targetGroup.modifiers.push({
        id: modId,
        modifier_name: modifier.modifier_name
      });
    }
  }

  public isAllGroupModifiersSelected(group: TargetModifierGroup): boolean {
    const targetGroup = this.findTargetModifierGroup(group);
    if (!targetGroup || !group.modifiers || group.modifiers.length === 0) return false;
    return group.modifiers.every((m) => targetGroup.modifiers.some((tm) => Number(tm.id) === Number(m.id)));
  }

  public toggleSelectAllInGroup(group: TargetModifierGroup): void {
    if (this.isAllGroupModifiersSelected(group)) {
      const targetGroup = this.findTargetModifierGroup(group);
      if (targetGroup) {
        const grpIdx = this.form.target_modifier_groups.indexOf(targetGroup);
        if (grpIdx > -1) {
          this.form.target_modifier_groups.splice(grpIdx, 1);
        }
      }
    } else {
      let targetGroup = this.findTargetModifierGroup(group);
      if (!targetGroup) {
        targetGroup = {
          id: group.id,
          name: group.name,
          code: group.code,
          modifiers: []
        };
        this.form.target_modifier_groups.push(targetGroup);
      }
      targetGroup.modifiers = group.modifiers.map((m) => ({
        id: Number(m.id),
        modifier_name: m.modifier_name
      }));
    }
  }

  public clearAllModifierRules(): void {
    this.form.target_modifier_groups = [];
  }

  public onSelectMenuItemFromDropdown(itemId: any): void {
    if (!itemId) return;
    const numId = Number(itemId);
    if (!this.form.target_menu_item_ids.includes(numId)) {
      this.form.target_menu_item_ids.push(numId);
    }
    this.selectedMenuItemToAdd = null;
    this.setActiveModifierItem(numId);
  }

  public removeTargetMenuItem(itemId: number): void {
    const idx = this.form.target_menu_item_ids.indexOf(itemId);
    if (idx > -1) {
      this.form.target_menu_item_ids.splice(idx, 1);
    }
    if (this.activeModifierItemId === itemId) {
      this.activeModifierItemId = this.form.target_menu_item_ids.length > 0 ? this.form.target_menu_item_ids[0] : null;
    }
  }

  public toggleConfigureItemModifiers(itemId: number): void {
    if (this.activeModifierItemId === itemId) {
      this.activeModifierItemId = null;
    } else {
      this.setActiveModifierItem(itemId);
    }
  }

  public getItemCategoryName(itemId: number): string {
    const item = this.menuItems.find((i) => i.id === itemId);
    if (!item) return "General";
    return this.getCategoryName(item.menu_category_id);
  }

  public getItemBasePrice(itemId: number): string {
    const item = this.menuItems.find((i) => i.id === itemId);
    return item?.base_price || "0.00";
  }

  public getGroupModifiersText(group: TargetModifierGroup): string {
    if (!group.modifiers || group.modifiers.length === 0) return "None";
    return group.modifiers.map((m) => m.modifier_name).join(", ");
  }

  public getItemModifierRules(itemId: number): TargetModifierGroup[] {
    const availableGroups = this.getAvailableModifierGroupsForItem(itemId);
    if (!availableGroups || availableGroups.length === 0) {
      return [];
    }
    return (this.form.target_modifier_groups || []).filter((tg) =>
      availableGroups.some((ag) => this.isSameModifierGroup(ag, tg))
    );
  }

  public get availableMenuItemsForDropdown(): MenuItem[] {
    return this.menuItems.filter((item) => !this.form.target_menu_item_ids.includes(item.id));
  }

  // ═══════════════════════════════════════════════════════════════════════
  // CATEGORIES SELECTION & HELPERS
  // ═══════════════════════════════════════════════════════════════════════

  public toggleCategoryTarget(categoryId: number): void {
    const idx = this.form.target_menu_category_ids.indexOf(categoryId);
    if (idx > -1) {
      this.form.target_menu_category_ids.splice(idx, 1);
    } else {
      this.form.target_menu_category_ids.push(categoryId);
    }
  }

  public isCategorySelected(categoryId: number): boolean {
    return this.form.target_menu_category_ids.includes(categoryId);
  }

  public onSelectCategoryFromDropdown(catId: any): void {
    if (!catId) return;
    const numId = Number(catId);
    if (!this.form.target_menu_category_ids.includes(numId)) {
      this.form.target_menu_category_ids.push(numId);
    }
    this.selectedCategoryToAdd = null;
  }

  public removeTargetCategory(catId: number): void {
    const idx = this.form.target_menu_category_ids.indexOf(catId);
    if (idx > -1) {
      this.form.target_menu_category_ids.splice(idx, 1);
    }
  }

  public get availableCategoriesForDropdown(): MenuCategory[] {
    return this.menuCategories.filter((cat) => !this.form.target_menu_category_ids.includes(cat.id));
  }

  public getCategoryItemCount(catId: number): number {
    return this.menuItems.filter((item) => item.menu_category_id === catId).length;
  }

  public getCategorySampleItems(catId: number): string {
    const items = this.menuItems.filter((item) => item.menu_category_id === catId);
    if (items.length === 0) return "No items assigned";
    const names = items.slice(0, 3).map((i) => i.name).join(", ");
    return items.length > 3 ? `${names} +${items.length - 3} more` : names;
  }

  public getCategoryIcon(catId: number): string {
    const cat = this.menuCategories.find((c) => c.id === catId);
    return cat?.icon || "category";
  }

  public isBuyXGetY(): boolean {
    return this.form.promotion_type === 'buy_x_get_y' || this.form.promotion_type === 'buyxgety';
  }

  public setPromotionType(type: string): void {
    this.form.promotion_type = type;
    if (this.isBuyXGetY()) {
      this.form.applies_to = "menu_item";
      this.onBuyGetItemChange();
      if (this.activeFormTab === "scope") {
        this.activeFormTab = "rules";
      }
    }
  }

  public onBuyGetItemChange(): void {
    const targets: number[] = [];
    if (this.form.buy_id != null && !isNaN(Number(this.form.buy_id))) {
      targets.push(Number(this.form.buy_id));
    }
    if (this.form.get_id != null && !isNaN(Number(this.form.get_id))) {
      targets.push(Number(this.form.get_id));
    }
    this.form.target_menu_item_ids = targets;
    if (this.isBuyXGetY()) {
      this.form.applies_to = "menu_item";
    }
  }

  // ═══════════════════════════════════════════════════════════════════════
  // MANUAL MODIFIER RULES BUILDER
  // ═══════════════════════════════════════════════════════════════════════

  public addModifierGroup(): void {
    if (!this.newModifierGroupName.trim()) {
      this.toasty.warning("Please provide a Modifier Group Name (e.g. Beverage Flavour).");
      return;
    }
    const newGroup: TargetModifierGroup = {
      id: Date.now(),
      name: this.newModifierGroupName.trim(),
      code: this.newModifierGroupCode.trim() || this.newModifierGroupName.trim().toUpperCase().replace(/\s+/g, "_"),
      modifiers: [],
    };
    this.form.target_modifier_groups.push(newGroup);
    this.newModifierGroupName = "";
    this.newModifierGroupCode = "";
  }

  public removeModifierGroup(groupId: number): void {
    this.form.target_modifier_groups = this.form.target_modifier_groups.filter(
      (g) => g.id !== groupId
    );
  }

  public addModifierToGroup(group: TargetModifierGroup): void {
    if (!this.newModifierName.trim()) {
      this.toasty.warning("Please type a modifier option name.");
      return;
    }
    const newMod: TargetModifier = {
      id: Date.now(),
      modifier_name: this.newModifierName.trim(),
    };
    group.modifiers.push(newMod);
    this.newModifierName = "";
  }

  public removeModifierFromGroup(group: TargetModifierGroup, modifierId: number): void {
    group.modifiers = group.modifiers.filter((m) => m.id !== modifierId);
  }

  // ═══════════════════════════════════════════════════════════════════════
  // TOGGLES AND SELECTIONS
  // ═══════════════════════════════════════════════════════════════════════

  public toggleCustomerType(typeId: string): void {
    const idx = this.form.target_customer_types.indexOf(typeId);
    if (idx > -1) {
      this.form.target_customer_types.splice(idx, 1);
    } else {
      this.form.target_customer_types.push(typeId);
    }
  }

  public isCustomerTypeSelected(typeId: string): boolean {
    return this.form.target_customer_types.includes(typeId);
  }

  public toggleCustomerTier(tierId: string): void {
    const idx = this.form.target_customer_tiers.indexOf(tierId);
    if (idx > -1) {
      this.form.target_customer_tiers.splice(idx, 1);
    } else {
      this.form.target_customer_tiers.push(tierId);
    }
  }

  public isCustomerTierSelected(tierId: string): boolean {
    return this.form.target_customer_tiers.includes(tierId);
  }

  public toggleScheduleDay(day: string): void {
    const idx = this.form.schedule_days.indexOf(day);
    if (idx > -1) {
      this.form.schedule_days.splice(idx, 1);
    } else {
      this.form.schedule_days.push(day);
    }
  }

  public isScheduleDaySelected(day: string): boolean {
    return this.form.schedule_days.includes(day);
  }

  public selectAllDays(): void {
    this.form.schedule_days = [...this.allDaysOfWeek];
  }

  public selectWeekdaysOnly(): void {
    this.form.schedule_days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
  }

  public selectWeekendsOnly(): void {
    this.form.schedule_days = ["Saturday", "Sunday"];
  }

  public getItemName(itemId?: number | null): string {
    if (!itemId) return "N/A";
    const found = this.menuItems.find((i) => i.id === itemId);
    return found ? found.name : `Item #${itemId}`;
  }

  public getCategoryName(catId?: number | null): string {
    if (!catId) return "General";
    const found = this.menuCategories.find((c) => c.id === catId);
    return found ? found.name : `Category #${catId}`;
  }

  // ═══════════════════════════════════════════════════════════════════════
  // WIZARD NAVIGATION HELPERS
  // ═══════════════════════════════════════════════════════════════════════

  public get formTabs(): Array<"basics" | "rules" | "scope" | "schedule"> {
    return this.isBuyXGetY()
      ? ["basics", "rules", "schedule"]
      : ["basics", "rules", "scope", "schedule"];
  }

  public get currentTabIndex(): number {
    return this.formTabs.indexOf(this.activeFormTab);
  }

  public get isFirstTab(): boolean {
    return this.currentTabIndex <= 0;
  }

  public get isLastTab(): boolean {
    return this.currentTabIndex === this.formTabs.length - 1;
  }

  public get nextTabLabel(): string {
    const tabs = this.formTabs;
    const nextIdx = this.currentTabIndex + 1;
    if (nextIdx >= tabs.length) return this.translate.instant("RESTAURANT.PROMOTIONS.WIZARD.SAVE_PROMOTION");
    const nextTab = tabs[nextIdx];
    switch (nextTab) {
      case "rules":
        return this.translate.instant("RESTAURANT.PROMOTIONS.WIZARD.TAB_RULES");
      case "scope":
        return this.translate.instant("RESTAURANT.PROMOTIONS.WIZARD.TAB_SCOPE");
      case "schedule":
        return this.isBuyXGetY()
          ? this.translate.instant("RESTAURANT.PROMOTIONS.WIZARD.TAB_SCHEDULE_BOGO")
          : this.translate.instant("RESTAURANT.PROMOTIONS.WIZARD.TAB_SCHEDULE");
      default:
        return this.translate.instant("RESTAURANT.PROMOTIONS.WIZARD.NEXT");
    }
  }

  public get prevTabLabel(): string {
    const tabs = this.formTabs;
    const prevIdx = this.currentTabIndex - 1;
    if (prevIdx < 0) return this.translate.instant("RESTAURANT.PROMOTIONS.WIZARD.BACK");
    const prevTab = tabs[prevIdx];
    switch (prevTab) {
      case "basics":
        return this.translate.instant("RESTAURANT.PROMOTIONS.WIZARD.TAB_BASICS");
      case "rules":
        return this.translate.instant("RESTAURANT.PROMOTIONS.WIZARD.TAB_RULES");
      case "scope":
        return this.translate.instant("RESTAURANT.PROMOTIONS.WIZARD.TAB_SCOPE");
      default:
        return this.translate.instant("RESTAURANT.PROMOTIONS.WIZARD.BACK");
    }
  }

  public nextTab(): void {
    const tabs = this.formTabs;
    const nextIdx = this.currentTabIndex + 1;
    if (nextIdx < tabs.length) {
      this.activeFormTab = tabs[nextIdx];
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    }
  }

  public prevTab(): void {
    const tabs = this.formTabs;
    const prevIdx = this.currentTabIndex - 1;
    if (prevIdx >= 0) {
      this.activeFormTab = tabs[prevIdx];
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    }
  }

  // ═══════════════════════════════════════════════════════════════════════
  // FORM SUBMISSION & SAVING
  // ═══════════════════════════════════════════════════════════════════════

  public savePromotion(): void {
    if (!this.validateForm()) return;

    this.saving = true;
    const payload = this.buildPayload();

    if (this.isEditMode && this.form.id) {
      const desiredStatus = Boolean(this.form.is_active);
      this.updatePromotionApi(this.form.id, payload).pipe(
        switchMap(() =>
          this.updatePromotionStatusApi(this.form.id!, desiredStatus).pipe(
            catchError((statusErr) => {
              console.warn("Failed to restore promotion status after update", statusErr);
              return of(null);
            })
          )
        )
      ).subscribe({
        next: () => {
          this.saving = false;
          this.toasty.success(this.translate.instant("RESTAURANT.PROMOTIONS.TOASTS.UPDATED_SUCCESS"));
          this.cancelForm();
        },
        error: (err) => {
          this.saving = false;
          this.toasty.error(err?.error?.message || this.translate.instant("RESTAURANT.PROMOTIONS.TOASTS.UPDATE_FAILED"));
        },
      });
    } else {
      this.createPromotionApi(payload).subscribe({
        next: () => {
          this.saving = false;
          this.toasty.success(this.translate.instant("RESTAURANT.PROMOTIONS.TOASTS.CREATED_SUCCESS"));
          this.cancelForm();
        },
        error: (err) => {
          this.saving = false;
          this.toasty.error(err?.error?.message || this.translate.instant("RESTAURANT.PROMOTIONS.TOASTS.CREATE_FAILED"));
        },
      });
    }
  }

  public buildPayload(): any {
    const isBogo = this.isBuyXGetY();

    const validModifierGroups = (!isBogo && this.form.target_modifier_groups || [])
      .filter((g) => g.modifiers && g.modifiers.length > 0)
      .map((g) => ({
        id: Number(g.id),
        name: g.name,
        code: g.code,
        modifiers: g.modifiers.map((m) => ({
          id: Number(m.id),
          modifier_name: m.modifier_name
        }))
      }));

    const metadataPayload: any = validModifierGroups.length > 0
      ? { target_modifier_groups: validModifierGroups }
      : {};

    const targetMenuItemIds: number[] = isBogo
      ? [
          ...(this.form.buy_id != null && !isNaN(Number(this.form.buy_id)) ? [Number(this.form.buy_id)] : []),
          ...(this.form.get_id != null && !isNaN(Number(this.form.get_id)) ? [Number(this.form.get_id)] : []),
        ]
      : (this.form.target_menu_item_ids || []);

    return {
      store_id: this.form.store_id || this.storeId,
      code: this.form.code.trim().toUpperCase(),
      name: this.form.name.trim(),
      description: this.form.description.trim(),
      promotion_type: this.form.promotion_type,
      discount_value: parseFloat(this.form.discount_value || "0").toFixed(2),
      applies_to: isBogo ? "menu_item" : this.form.applies_to,
      target_menu_item_ids: targetMenuItemIds,
      target_menu_category_ids: isBogo ? [] : (this.form.target_menu_category_ids || []),
      target_customer_types: this.form.target_customer_types || [],
      target_customer_tiers: this.form.target_customer_tiers || [],
      min_order_amount: (this.form.min_order_amount !== null && this.form.min_order_amount !== undefined && String(this.form.min_order_amount).trim() !== "")
        ? parseFloat(String(this.form.min_order_amount)).toFixed(2)
        : null,
      min_quantity: parseFloat(this.form.min_quantity || "1").toFixed(3),
      coupon_code: this.form.coupon_code.trim(),
      valid_from: this.localDateTimeToUtcIso(this.form.valid_from_date, this.form.valid_from_time, "00:00"),
      valid_to: this.localDateTimeToUtcIso(this.form.valid_to_date, this.form.valid_to_time, "23:59"),
      schedule_json:
        this.form.promotion_type === "happy_hour"
          ? {
              days: this.form.schedule_days.length > 0 ? this.form.schedule_days : [...this.allDaysOfWeek],
              start_time: this.localTimeToUtc(this.form.schedule_start_time, "00:00"),
              end_time: this.localTimeToUtc(this.form.schedule_end_time, "23:59"),
            }
          : {},
      action_metadata: isBogo
        ? {
            buy_id: this.form.buy_id != null ? Number(this.form.buy_id) : null,
            buy_qty: Number(this.form.buy_qty ?? 2),
            get_id: this.form.get_id != null ? Number(this.form.get_id) : null,
            get_qty: Number(this.form.get_qty ?? 1),
            discount_percent: Number(this.form.discount_percent ?? 100),
          }
        : {},
      usage_limit: Number(this.form.usage_limit || 0),
      usage_per_customer: Number(this.form.usage_per_customer || 0),
      is_stackable: this.form.is_stackable,
      is_active: this.form.is_active,
      created_by: this.form.created_by || 1,
      metadata: metadataPayload,
    };
  }

  public validateForm(): boolean {
    if (!this.form.name.trim()) {
      this.toasty.error(this.translate.instant("RESTAURANT.PROMOTIONS.TOASTS.NAME_REQUIRED"));
      this.activeFormTab = "basics";
      return false;
    }
    if (!this.form.code.trim()) {
      this.toasty.error(this.translate.instant("RESTAURANT.PROMOTIONS.TOASTS.CODE_REQUIRED"));
      this.activeFormTab = "basics";
      return false;
    }
    if (this.isBuyXGetY()) {
      if (!this.form.buy_id || !this.form.get_id) {
        this.toasty.error(this.translate.instant("RESTAURANT.PROMOTIONS.TOASTS.BOGO_ITEMS_REQUIRED"));
        this.activeFormTab = "rules";
        return false;
      }
    } else {
      if (this.form.applies_to === "menu_item" && (!this.form.target_menu_item_ids || this.form.target_menu_item_ids.length === 0)) {
        this.toasty.error(this.translate.instant("RESTAURANT.PROMOTIONS.TOASTS.SCOPE_ITEM_REQUIRED"));
        this.activeFormTab = "scope";
        return false;
      }
      if (this.form.applies_to === "menu_category" && (!this.form.target_menu_category_ids || this.form.target_menu_category_ids.length === 0)) {
        this.toasty.error(this.translate.instant("RESTAURANT.PROMOTIONS.TOASTS.SCOPE_CATEGORY_REQUIRED"));
        this.activeFormTab = "scope";
        return false;
      }
    }
    return true;
  }

  public createPromotionApi(payload: any): Observable<RestaurantPromotion> {
    return this.http.post<any>(this.apiUrl, payload).pipe(
      map((res) => (res?.data !== undefined ? res.data : res))
    );
  }

  public updatePromotionApi(id: number | string, payload: any): Observable<RestaurantPromotion> {
    return this.http.put<any>(`${this.apiUrl}/${id}`, payload).pipe(
      map((res) => (res?.data !== undefined ? res.data : res))
    );
  }

  public updatePromotionStatusApi(id: number | string, active: boolean): Observable<any> {
    return this.http.patch<any>(`${this.apiUrl}/${id}/status`, { is_active: active });
  }

  // ═══════════════════════════════════════════════════════════════════════
  // TIMEZONE UTILITIES (LOCAL <-> UTC)
  // ═══════════════════════════════════════════════════════════════════════

  public localDateTimeToUtcIso(dateStr?: string, timeStr?: string, defaultTime: string = "00:00"): string {
    if (!dateStr || !dateStr.trim()) return "";
    const time = (timeStr && timeStr.trim()) ? timeStr.trim() : defaultTime;
    const [year, month, day] = dateStr.trim().split("-").map(Number);
    const [hours, minutes] = time.split(":").map(Number);
    const localDate = new Date(year, (month || 1) - 1, day || 1, hours || 0, minutes || 0, 0);
    return isNaN(localDate.getTime()) ? `${dateStr}T${time}:00Z` : localDate.toISOString();
  }

  public utcToLocalDateParts(utcString?: string, defaultDate: string = "", defaultTime: string = "00:00"): { date: string; time: string } {
    if (!utcString || !utcString.trim()) {
      return { date: defaultDate, time: defaultTime };
    }
    const s = utcString.trim();
    const hasTz = s.endsWith("Z") || /[+-]\d{2}(:\d{2})?$/.test(s);
    const timeString = hasTz ? s : (s.includes("T") ? s + "Z" : s.replace(" ", "T") + "Z");
    const d = new Date(timeString);
    if (isNaN(d.getTime())) {
      const parts = s.split("T");
      return { date: parts[0] || defaultDate, time: parts[1] ? parts[1].substring(0, 5) : defaultTime };
    }
    const pad = (n: number) => n.toString().padStart(2, "0");
    return {
      date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
    };
  }

  public localTimeToUtc(timeStr?: string, defaultTime: string = "00:00"): string {
    if (!timeStr || !timeStr.trim()) return defaultTime;
    const today = "2026-01-01";
    const utcIso = this.localDateTimeToUtcIso(today, timeStr.trim(), defaultTime);
    return utcIso ? utcIso.substring(11, 16) : defaultTime;
  }

  public utcTimeToLocal(utcTimeStr?: string, defaultTime: string = "00:00"): string {
    if (!utcTimeStr || !utcTimeStr.trim()) return defaultTime;
    const cleanTime = utcTimeStr.trim();
    const utcIso = cleanTime.includes("T")
      ? cleanTime
      : `2026-01-01T${cleanTime.length === 5 ? cleanTime + ":00" : cleanTime}${cleanTime.endsWith("Z") ? "" : "Z"}`;
    const localParts = this.utcToLocalDateParts(utcIso, "2026-01-01", defaultTime);
    return localParts.time || defaultTime;
  }

  public getDefaultFormState(): PromotionFormState {
    const now = new Date();
    const pad = (n: number) => n.toString().padStart(2, "0");
    const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const nextYearStr = `${now.getFullYear()}-12-31`;

    return {
      id: undefined,
      store_id: this.storeId || 6,
      code: `PROMO-${Math.random().toString(36).substring(2, 7).toUpperCase()}`,
      name: "",
      description: "",
      promotion_type: "percentage_discount",
      discount_value: "20.00",
      applies_to: "menu_item",
      target_menu_item_ids: [],
      target_menu_category_ids: [],
      target_customer_types: [],
      target_customer_tiers: [],
      min_order_amount: "",
      min_quantity: "1.000",
      coupon_code: "",
      valid_from_date: todayStr,
      valid_from_time: "00:00",
      valid_to_date: nextYearStr,
      valid_to_time: "23:59",
      schedule_days: [...this.allDaysOfWeek],
      schedule_start_time: "00:00",
      schedule_end_time: "23:59",
      buy_id: null,
      buy_qty: 2,
      get_id: null,
      get_qty: 1,
      discount_percent: 100,
      usage_limit: 1000,
      usage_per_customer: 5,
      is_stackable: false,
      is_active: true,
      created_by: 1,
      target_modifier_groups: [],
    };
  }

  public mapPromoToFormState(promo: RestaurantPromotion): PromotionFormState {
    const now = new Date();
    const pad = (n: number) => n.toString().padStart(2, "0");
    const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const endYearStr = `${now.getFullYear()}-12-31`;

    const fromParts = this.utcToLocalDateParts(promo.valid_from, todayStr, "00:00");
    const toParts = this.utcToLocalDateParts(promo.valid_to, endYearStr, "23:59");
    const fromDate = fromParts.date;
    const fromTime = fromParts.time;
    const toDate = toParts.date;
    const toTime = toParts.time;

    const isBogo = promo.promotion_type === 'buy_x_get_y' || promo.promotion_type === 'buyxgety';
    const buyId = promo.action_metadata?.buy_id != null ? Number(promo.action_metadata.buy_id) : null;
    const getId = promo.action_metadata?.get_id != null ? Number(promo.action_metadata.get_id) : null;
    let targetItems: number[] = Array.isArray(promo.target_menu_item_ids) ? [...promo.target_menu_item_ids] : [];
    if (isBogo && targetItems.length === 0) {
      if (buyId) targetItems.push(buyId);
      if (getId) targetItems.push(getId);
    }

    return {
      id: promo.id,
      store_id: promo.store_id || this.storeId,
      code: promo.code || "",
      name: promo.name || "",
      description: promo.description || "",
      promotion_type: promo.promotion_type || "percentage_discount",
      discount_value: promo.discount_value || "0.00",
      applies_to: isBogo ? "menu_item" : (promo.applies_to || "menu_item"),
      target_menu_item_ids: targetItems,
      target_menu_category_ids: isBogo ? [] : (Array.isArray(promo.target_menu_category_ids)
        ? [...promo.target_menu_category_ids]
        : []),
      target_customer_types: Array.isArray(promo.target_customer_types)
        ? [...promo.target_customer_types]
        : [],
      target_customer_tiers: Array.isArray(promo.target_customer_tiers)
        ? [...promo.target_customer_tiers]
        : [],
      min_order_amount: promo.min_order_amount != null && String(promo.min_order_amount).trim() !== "" ? String(promo.min_order_amount) : "",
      min_quantity: promo.min_quantity || "1.000",
      coupon_code: promo.coupon_code || "",
      valid_from_date: fromDate,
      valid_from_time: fromTime,
      valid_to_date: toDate,
      valid_to_time: toTime,
      schedule_days:
        promo.schedule_json && Array.isArray(promo.schedule_json.days)
          ? [...promo.schedule_json.days]
          : [...this.allDaysOfWeek],
      schedule_start_time: this.utcTimeToLocal(promo.schedule_json?.start_time, "00:00"),
      schedule_end_time: this.utcTimeToLocal(promo.schedule_json?.end_time, "23:59"),
      buy_id: promo.action_metadata?.buy_id != null ? Number(promo.action_metadata.buy_id) : null,
      buy_qty: promo.action_metadata?.buy_qty != null ? Number(promo.action_metadata.buy_qty) : 2,
      get_id: promo.action_metadata?.get_id != null ? Number(promo.action_metadata.get_id) : null,
      get_qty: promo.action_metadata?.get_qty != null ? Number(promo.action_metadata.get_qty) : 1,
      discount_percent:
        promo.action_metadata?.discount_percent != null
          ? Number(promo.action_metadata.discount_percent)
          : 100,
      usage_limit: promo.usage_limit || 1000,
      usage_per_customer: promo.usage_per_customer || 5,
      is_stackable: Boolean(promo.is_stackable),
      is_active: promo.is_active !== undefined ? promo.is_active : true,
      created_by: promo.created_by || 1,
      target_modifier_groups:
        promo.metadata?.target_modifier_groups &&
        Array.isArray(promo.metadata.target_modifier_groups)
          ? JSON.parse(JSON.stringify(promo.metadata.target_modifier_groups))
          : [],
    };
  }
}
