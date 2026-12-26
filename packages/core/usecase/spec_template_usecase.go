package usecase

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
)

// =====================================================
// Generic manufacturing specs: JSON-schema driven spec
// templates, product links and customer spec profiles.
// Zero garment-specific logic lives here.
// =====================================================

var defaultSpecSchema = json.RawMessage(`{"type":"object","properties":{}}`)

type SpecTemplateUseCase struct {
	repo *repository.Queries
}

func NewSpecTemplateUseCase(repo *repository.Queries) *SpecTemplateUseCase {
	return &SpecTemplateUseCase{repo: repo}
}

// WithRepository returns a request-scoped use case bound to repo.
func (uc *SpecTemplateUseCase) WithRepository(repo *repository.Queries) *SpecTemplateUseCase {
	cp := *uc
	cp.repo = repo
	return &cp
}

func (uc *SpecTemplateUseCase) repoOrErr() *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	return nil
}

type CreateSpecTemplateInput struct {
	OrganizationID int32           `json:"organization_id"`
	Code           string          `json:"code"`
	Name           string          `json:"name"`
	Description    string          `json:"description"`
	Schema         json.RawMessage `json:"schema"`
	PricingRules   json.RawMessage `json:"pricing_rules"`
	UiSchema       json.RawMessage `json:"ui_schema"`
	Metadata       json.RawMessage `json:"metadata"`
	CreatedBy      *int32          `json:"created_by,omitempty"`
}

type UpdateSpecTemplateInput struct {
	Name         *string         `json:"name,omitempty"`
	Description  *string         `json:"description,omitempty"`
	Schema       json.RawMessage `json:"schema,omitempty"`
	PricingRules json.RawMessage `json:"pricing_rules,omitempty"`
	UiSchema     json.RawMessage `json:"ui_schema,omitempty"`
	IsActive     *bool           `json:"is_active,omitempty"`
	Metadata     json.RawMessage `json:"metadata,omitempty"`
}

type CreateProductSpecLinkInput struct {
	OrganizationID        int32     `json:"organization_id"`
	ProductID             int32     `json:"product_id"`
	ProductVariantID      *int32    `json:"product_variant_id,omitempty"`
	SpecTemplateID        uuid.UUID `json:"spec_template_id"`
	AddonServiceProductID *int32    `json:"addon_service_product_id,omitempty"`
	IsRequired            bool      `json:"is_required"`
	IsActive              *bool     `json:"is_active,omitempty"`
	SortOrder             int32     `json:"sort_order"`
	Metadata              json.RawMessage `json:"metadata,omitempty"`
}

type UpdateProductSpecLinkInput struct {
	AddonServiceProductID *int32          `json:"addon_service_product_id,omitempty"`
	IsRequired            *bool           `json:"is_required,omitempty"`
	IsActive              *bool           `json:"is_active,omitempty"`
	SortOrder             *int32          `json:"sort_order,omitempty"`
	Metadata              json.RawMessage `json:"metadata,omitempty"`
}

type CreateCustomerSpecProfileInput struct {
	OrganizationID int32           `json:"organization_id"`
	CustomerID     uuid.UUID       `json:"customer_id"`
	SpecTemplateID uuid.UUID       `json:"spec_template_id"`
	ProfileName    string          `json:"profile_name"`
	SpecValues     json.RawMessage `json:"spec_values"`
	IsDefault      bool            `json:"is_default"`
	Metadata       json.RawMessage `json:"metadata"`
	CreatedBy      *int32          `json:"created_by,omitempty"`
}

type UpdateCustomerSpecProfileInput struct {
	ProfileName *string         `json:"profile_name,omitempty"`
	SpecValues  json.RawMessage `json:"spec_values,omitempty"`
	IsDefault   *bool           `json:"is_default,omitempty"`
	Metadata    json.RawMessage `json:"metadata,omitempty"`
}

// SpecResolution is the validated outcome of applying a product spec template.
type SpecResolution struct {
	SpecTemplateID        uuid.UUID         `json:"spec_template_id"`
	TemplateCode          string            `json:"template_code"`
	TemplateName          string            `json:"template_name"`
	Values                map[string]any    `json:"values"`
	PriceAdjustment       float64           `json:"price_adjustment"`
	LeadTimeDays          int32             `json:"lead_time_days"`
	AddonServiceProductID *int32            `json:"addon_service_product_id,omitempty"`
	AddonSKU              string            `json:"addon_sku,omitempty"`
	AddonName             string            `json:"addon_name,omitempty"`
	Metadata              json.RawMessage   `json:"metadata,omitempty"`
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		return pgErr.Code == "23505"
	}
	return false
}

func rawJSONOrEmpty(raw json.RawMessage) json.RawMessage {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return json.RawMessage(`{}`)
	}
	return trimmed
}

func decodeJSONObject(raw json.RawMessage) (map[string]any, error) {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return map[string]any{}, nil
	}
	var obj map[string]any
	if err := json.Unmarshal(trimmed, &obj); err != nil {
		return nil, fmt.Errorf("expected a JSON object: %w", err)
	}
	if obj == nil {
		obj = map[string]any{}
	}
	return obj, nil
}

func specNumericFloat(n pgtype.Numeric) float64 {
	f, err := n.Float64Value()
	if err != nil || !f.Valid {
		return 0
	}
	return f.Float64
}

func isFiniteNumber(v float64) bool {
	return !math.IsNaN(v) && !math.IsInf(v, 0)
}

var allowedSpecFieldTypes = map[string]bool{
	"string": true, "number": true, "integer": true,
	"boolean": true, "array": true, "object": true,
}

// ValidateSpecSchema validates a JSON Schema draft-07 subset describing spec
// fields. Only the generic subset supported by ValidateSpecValues is allowed.
func ValidateSpecSchema(raw json.RawMessage) error {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return nil
	}
	obj, err := decodeJSONObject(trimmed)
	if err != nil {
		return fmt.Errorf("spec schema: %w", err)
	}
	if len(obj) == 0 {
		return nil
	}
	if t, ok := obj["type"]; ok {
		ts, isStr := t.(string)
		if !isStr || ts != "object" {
			return fmt.Errorf("spec schema: root type must be \"object\"")
		}
	}
	props, hasProps := obj["properties"]
	if !hasProps {
		return nil
	}
	propsMap, ok := props.(map[string]any)
	if !ok {
		return fmt.Errorf("spec schema: \"properties\" must be an object")
	}
	for key, propRaw := range propsMap {
		prop, ok := propRaw.(map[string]any)
		if !ok {
			return fmt.Errorf("spec schema: property %q must be an object", key)
		}
		if typeRaw, hasType := prop["type"]; hasType {
			ts, ok := typeRaw.(string)
			if !ok || !allowedSpecFieldTypes[ts] {
				return fmt.Errorf("spec schema: property %q has unsupported type %v", key, typeRaw)
			}
		}
		if enumRaw, hasEnum := prop["enum"]; hasEnum {
			arr, ok := enumRaw.([]any)
			if !ok || len(arr) == 0 {
				return fmt.Errorf("spec schema: property %q enum must be a non-empty array", key)
			}
		}
		for _, bound := range []string{"minimum", "maximum", "minLength", "maxLength", "minItems", "maxItems", "multipleOf"} {
			if v, ok := prop[bound]; ok {
				f, ok := v.(float64)
				if !ok || !isFiniteNumber(f) {
					return fmt.Errorf("spec schema: property %q %s must be a finite number", key, bound)
				}
				if bound == "multipleOf" && f <= 0 {
					return fmt.Errorf("spec schema: property %q multipleOf must be > 0", key)
				}
				if bound == "minLength" || bound == "maxLength" || bound == "minItems" || bound == "maxItems" {
					if f < 0 || math.Trunc(f) != f {
						return fmt.Errorf("spec schema: property %q %s must be a non-negative integer", key, bound)
					}
				}
			}
		}
		if minV, okMin := prop["minimum"]; okMin {
			if maxV, okMax := prop["maximum"]; okMax {
				if minV.(float64) > maxV.(float64) {
					return fmt.Errorf("spec schema: property %q minimum exceeds maximum", key)
				}
			}
		}
	}
	if requiredRaw, hasRequired := obj["required"]; hasRequired {
		reqArr, ok := requiredRaw.([]any)
		if !ok {
			return fmt.Errorf("spec schema: \"required\" must be an array of property keys")
		}
		for _, req := range reqArr {
			reqKey, ok := req.(string)
			if !ok || strings.TrimSpace(reqKey) == "" {
				return fmt.Errorf("spec schema: \"required\" entries must be non-empty strings")
			}
			if _, exists := propsMap[reqKey]; !exists {
				return fmt.Errorf("spec schema: required property %q is not declared in properties", reqKey)
			}
		}
	}
	return nil
}

func validateSpecValue(key string, prop map[string]any, value any) error {
	if value == nil {
		return nil
	}
	if enumRaw, hasEnum := prop["enum"]; hasEnum {
		enumVals, _ := enumRaw.([]any)
		matched := false
		for _, ev := range enumVals {
			if fmt.Sprintf("%v", ev) == fmt.Sprintf("%v", value) {
				// Compare numeric values loosely (JSON numbers decode as float64).
				if ef, ok := ev.(float64); ok {
					if vf, ok := value.(float64); ok && ef == vf {
						matched = true
						break
					}
					continue
				}
				matched = true
				break
			}
		}
		if !matched {
			return fmt.Errorf("spec value %q is not one of the allowed enum values", key)
		}
	}

	typeStr, _ := prop["type"].(string)
	switch typeStr {
	case "string":
		s, ok := value.(string)
		if !ok {
			return fmt.Errorf("spec value %q must be a string", key)
		}
		if v, ok := prop["minLength"].(float64); ok && float64(len([]rune(s))) < v {
			return fmt.Errorf("spec value %q must be at least %d characters", key, int(v))
		}
		if v, ok := prop["maxLength"].(float64); ok && float64(len([]rune(s))) > v {
			return fmt.Errorf("spec value %q must be at most %d characters", key, int(v))
		}
	case "number", "integer":
		num, ok := toFloat64Value(value)
		if !ok {
			return fmt.Errorf("spec value %q must be a number", key)
		}
		if typeStr == "integer" && math.Trunc(num) != num {
			return fmt.Errorf("spec value %q must be an integer", key)
		}
		if v, ok := prop["minimum"].(float64); ok && num < v {
			return fmt.Errorf("spec value %q must be >= %v", key, v)
		}
		if v, ok := prop["maximum"].(float64); ok && num > v {
			return fmt.Errorf("spec value %q must be <= %v", key, v)
		}
		if v, ok := prop["multipleOf"].(float64); ok && v > 0 {
			ratio := num / v
			if math.Abs(ratio-math.Round(ratio)) > 1e-9 {
				return fmt.Errorf("spec value %q must be a multiple of %v", key, v)
			}
		}
	case "boolean":
		if _, ok := value.(bool); !ok {
			return fmt.Errorf("spec value %q must be a boolean", key)
		}
	case "array":
		arr, ok := value.([]any)
		if !ok {
			return fmt.Errorf("spec value %q must be an array", key)
		}
		if v, ok := prop["minItems"].(float64); ok && float64(len(arr)) < v {
			return fmt.Errorf("spec value %q must contain at least %d items", key, int(v))
		}
		if v, ok := prop["maxItems"].(float64); ok && float64(len(arr)) > v {
			return fmt.Errorf("spec value %q must contain at most %d items", key, int(v))
		}
		if itemSchema, ok := prop["items"].(map[string]any); ok {
			for i, item := range arr {
				if err := validateSpecValue(fmt.Sprintf("%s[%d]", key, i), itemSchema, item); err != nil {
					return err
				}
			}
		}
	case "object":
		obj, ok := value.(map[string]any)
		if !ok {
			return fmt.Errorf("spec value %q must be an object", key)
		}
		if nestedProps, ok := prop["properties"].(map[string]any); ok {
			for nk, nv := range obj {
				if np, ok := nestedProps[nk].(map[string]any); ok {
					if err := validateSpecValue(key+"."+nk, np, nv); err != nil {
						return err
					}
				}
			}
		}
	}
	return nil
}

func toFloat64Value(value any) (float64, bool) {
	switch v := value.(type) {
	case float64:
		return v, isFiniteNumber(v)
	case float32:
		return float64(v), isFiniteNumber(float64(v))
	case int:
		return float64(v), true
	case int32:
		return float64(v), true
	case int64:
		return float64(v), true
	case json.Number:
		f, err := v.Float64()
		return f, err == nil && isFiniteNumber(f)
	default:
		return 0, false
	}
}

// ValidateSpecValues validates spec values against a JSON Schema draft-07 subset.
func ValidateSpecValues(schemaRaw json.RawMessage, values map[string]any) error {
	schemaObj, err := decodeJSONObject(schemaRaw)
	if err != nil {
		return fmt.Errorf("spec schema: %w", err)
	}
	if len(schemaObj) == 0 {
		return nil
	}
	propsMap, _ := schemaObj["properties"].(map[string]any)
	if values == nil {
		values = map[string]any{}
	}
	if reqArr, ok := schemaObj["required"].([]any); ok {
		for _, reqRaw := range reqArr {
			reqKey, _ := reqRaw.(string)
			if reqKey == "" {
				continue
			}
			v, exists := values[reqKey]
			if !exists || v == nil {
				return fmt.Errorf("spec value %q is required", reqKey)
			}
			if s, ok := v.(string); ok && strings.TrimSpace(s) == "" {
				return fmt.Errorf("spec value %q is required", reqKey)
			}
		}
	}
	if addProps, ok := schemaObj["additionalProperties"].(bool); ok && !addProps {
		for key := range values {
			if _, declared := propsMap[key]; !declared {
				return fmt.Errorf("spec value %q is not allowed", key)
			}
		}
	}
	keys := make([]string, 0, len(values))
	for k := range values {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, key := range keys {
		prop, declared := propsMap[key].(map[string]any)
		if !declared {
			continue
		}
		if err := validateSpecValue(key, prop, values[key]); err != nil {
			return err
		}
	}
	return nil
}

// ValidateSpecValuesJSON validates raw JSON values against the schema.
func ValidateSpecValuesJSON(schemaRaw json.RawMessage, rawValues json.RawMessage) (map[string]any, error) {
	values, err := decodeJSONObject(rawValues)
	if err != nil {
		return nil, fmt.Errorf("spec values: %w", err)
	}
	if err := ValidateSpecSchema(schemaRaw); err != nil {
		return nil, err
	}
	if err := ValidateSpecValues(schemaRaw, values); err != nil {
		return nil, err
	}
	return values, nil
}

type specFieldPricingRules struct {
	PriceMap    map[string]float64 `json:"price_map"`
	LeadTimeMap map[string]int32   `json:"lead_time_map"`
}

type specPricingRules struct {
	BasePrice    float64                         `json:"base_price"`
	LeadTimeDays int32                           `json:"lead_time_days"`
	Fields       map[string]specFieldPricingRules `json:"fields"`
}

func specValueKey(v any) string {
	switch val := v.(type) {
	case string:
		return val
	case float64:
		return strconv.FormatFloat(val, 'f', -1, 64)
	case bool:
		return strconv.FormatBool(val)
	case int:
		return strconv.Itoa(val)
	case int32:
		return strconv.FormatInt(int64(val), 10)
	case int64:
		return strconv.FormatInt(val, 10)
	default:
		return ""
	}
}

// ComputeSpecPricing evaluates generic pricing rules against validated values.
// Supported rules: base_price, lead_time_days, and
// fields.<key>.price_map / fields.<key>.lead_time_map keyed by value.
func ComputeSpecPricing(pricingRulesRaw json.RawMessage, values map[string]any) (float64, int32, error) {
	trimmed := bytes.TrimSpace(pricingRulesRaw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) || bytes.Equal(trimmed, []byte("{}")) {
		return 0, 0, nil
	}
	var rules specPricingRules
	if err := json.Unmarshal(trimmed, &rules); err != nil {
		return 0, 0, fmt.Errorf("pricing_rules: %w", err)
	}
	if !isFiniteNumber(rules.BasePrice) {
		return 0, 0, fmt.Errorf("pricing_rules.base_price must be finite")
	}
	if rules.LeadTimeDays < 0 {
		return 0, 0, fmt.Errorf("pricing_rules.lead_time_days cannot be negative")
	}
	priceAdj := rules.BasePrice
	leadTime := rules.LeadTimeDays
	if len(values) == 0 {
		return priceAdj, leadTime, nil
	}

	keys := make([]string, 0, len(rules.Fields))
	for k := range rules.Fields {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, fieldKey := range keys {
		val, exists := values[fieldKey]
		if !exists || val == nil {
			continue
		}
		key := specValueKey(val)
		if key == "" {
			continue
		}
		fieldRule := rules.Fields[fieldKey]
		if price, ok := fieldRule.PriceMap[key]; ok {
			if !isFiniteNumber(price) {
				return 0, 0, fmt.Errorf("pricing_rules.fields.%s.price_map[%q] must be finite", fieldKey, key)
			}
			priceAdj += price
		}
		if extra, ok := fieldRule.LeadTimeMap[key]; ok {
			if extra < 0 {
				return 0, 0, fmt.Errorf("pricing_rules.fields.%s.lead_time_map[%q] cannot be negative", fieldKey, key)
			}
			leadTime += extra
		}
	}
	return priceAdj, leadTime, nil
}

// ValidatePricingRules validates a pricing_rules JSON document.
func ValidatePricingRules(raw json.RawMessage) error {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) || bytes.Equal(trimmed, []byte("{}")) {
		return nil
	}
	_, _, err := ComputeSpecPricing(trimmed, nil)
	return err
}

// ResolveProductSpec resolves the active spec link for a product (optionally
// variant/template-scoped), validates the raw values against the template
// schema, and computes generic price adjustment and lead time.
// Returns (nil, nil) when the product has no matching active spec link.
func ResolveProductSpec(
	ctx context.Context,
	repo *repository.Queries,
	orgID int32,
	productID int32,
	productVariantID *int32,
	specTemplateID *uuid.UUID,
	rawValues json.RawMessage,
) (*SpecResolution, error) {
	if repo == nil || orgID <= 0 || productID <= 0 {
		return nil, fmt.Errorf("repository, organization_id and product_id are required")
	}
	links, err := repo.ListProductSpecLinksByProduct(ctx, repository.ListProductSpecLinksByProductParams{
		OrganizationID: orgID,
		ProductID:      productID,
	})
	if err != nil {
		return nil, fmt.Errorf("list product spec links: %w", err)
	}
	var match *repository.ListProductSpecLinksByProductRow
	for i := range links {
		row := &links[i]
		if specTemplateID != nil && row.SpecTemplateID != *specTemplateID {
			continue
		}
		if productVariantID != nil && row.ProductVariantID.Valid && row.ProductVariantID.Int32 != *productVariantID {
			continue
		}
		// Prefer an exact variant-scoped link when one exists.
		if match == nil {
			match = row
			continue
		}
		if productVariantID != nil && row.ProductVariantID.Valid && row.ProductVariantID.Int32 == *productVariantID && (!match.ProductVariantID.Valid || match.ProductVariantID.Int32 != *productVariantID) {
			match = row
		}
	}
	if match == nil {
		if specTemplateID != nil {
			return nil, fmt.Errorf("spec template %s is not linked to product %d", specTemplateID.String(), productID)
		}
		return nil, nil
	}

	values, err := decodeJSONObject(rawValues)
	if err != nil {
		return nil, fmt.Errorf("spec values: %w", err)
	}
	if match.IsRequired && len(values) == 0 {
		return nil, fmt.Errorf("spec values are required for template %q", match.TemplateCode)
	}
	if err := ValidateSpecValues(match.TemplateSchema, values); err != nil {
		return nil, fmt.Errorf("template %q: %w", match.TemplateCode, err)
	}
	priceAdj, leadTime, err := ComputeSpecPricing(match.TemplatePricingRules, values)
	if err != nil {
		return nil, fmt.Errorf("template %q: %w", match.TemplateCode, err)
	}

	res := &SpecResolution{
		SpecTemplateID:  match.SpecTemplateID,
		TemplateCode:    match.TemplateCode,
		TemplateName:    match.TemplateName,
		Values:          values,
		PriceAdjustment: priceAdj,
		LeadTimeDays:    leadTime,
	}
	if match.AddonServiceProductID.Valid && match.AddonServiceProductID.Int32 > 0 {
		addonID := match.AddonServiceProductID.Int32
		res.AddonServiceProductID = &addonID
	}
	if match.AddonSku.Valid {
		res.AddonSKU = match.AddonSku.String
	}
	if match.AddonName.Valid {
		res.AddonName = match.AddonName.String
	}
	return res, nil
}

// -----------------------------------------------------
// Spec template CRUD
// -----------------------------------------------------

func (uc *SpecTemplateUseCase) CreateSpecTemplate(ctx context.Context, input CreateSpecTemplateInput) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if input.OrganizationID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil)
	}
	code := strings.TrimSpace(input.Code)
	name := strings.TrimSpace(input.Name)
	if code == "" || name == "" {
		return utils.NewResponse(utils.CodeBadReq, "code and name are required", nil)
	}
	schemaRaw := rawJSONOrEmpty(input.Schema)
	if err := ValidateSpecSchema(schemaRaw); err != nil {
		return utils.NewResponse(utils.CodeBadReq, err.Error(), nil)
	}
	pricingRaw := rawJSONOrEmpty(input.PricingRules)
	if err := ValidatePricingRules(pricingRaw); err != nil {
		return utils.NewResponse(utils.CodeBadReq, err.Error(), nil)
	}
	var createdBy pgtype.Int4
	if input.CreatedBy != nil && *input.CreatedBy > 0 {
		createdBy = pgtype.Int4{Int32: *input.CreatedBy, Valid: true}
	}
	row, err := uc.repo.CreateSpecTemplate(ctx, repository.CreateSpecTemplateParams{
		OrganizationID: input.OrganizationID,
		Code:           code,
		Name:           name,
		Description:    pgtype.Text{String: input.Description, Valid: strings.TrimSpace(input.Description) != ""},
		Schema:         schemaRaw,
		PricingRules:   pricingRaw,
		UiSchema:       rawJSONOrEmpty(input.UiSchema),
		Metadata:       rawJSONOrEmpty(input.Metadata),
		CreatedBy:      createdBy,
	})
	if err != nil {
		if isUniqueViolation(err) {
			return utils.NewResponse(utils.CodeConflict, fmt.Sprintf("spec template code %q already exists", code), nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to create spec template: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeCreated, "spec template created", row)
}

func (uc *SpecTemplateUseCase) GetSpecTemplate(ctx context.Context, orgID int32, id uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if orgID <= 0 || id == uuid.Nil {
		return utils.NewResponse(utils.CodeBadReq, "organization_id and id are required", nil)
	}
	row, err := uc.repo.GetSpecTemplateByID(ctx, repository.GetSpecTemplateByIDParams{ID: id, OrganizationID: orgID})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "spec template not found", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load spec template: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "spec template fetched", row)
}

func (uc *SpecTemplateUseCase) ListSpecTemplates(ctx context.Context, orgID int32, activeOnly bool) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if orgID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil)
	}
	var (
		rows []repository.SpecTemplate
		err  error
	)
	if activeOnly {
		rows, err = uc.repo.ListActiveSpecTemplatesByOrg(ctx, orgID)
	} else {
		rows, err = uc.repo.ListSpecTemplatesByOrg(ctx, orgID)
	}
	if err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to list spec templates: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "spec templates listed", rows)
}

func (uc *SpecTemplateUseCase) UpdateSpecTemplate(ctx context.Context, orgID int32, id uuid.UUID, input UpdateSpecTemplateInput) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	existing, err := uc.repo.GetSpecTemplateByID(ctx, repository.GetSpecTemplateByIDParams{ID: id, OrganizationID: orgID})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "spec template not found", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load spec template: %v", err), nil)
	}
	name := existing.Name
	if input.Name != nil && strings.TrimSpace(*input.Name) != "" {
		name = strings.TrimSpace(*input.Name)
	}
	description := existing.Description
	if input.Description != nil {
		description = pgtype.Text{String: *input.Description, Valid: strings.TrimSpace(*input.Description) != ""}
	}
	schemaRaw := existing.Schema
	if len(bytes.TrimSpace(input.Schema)) > 0 {
		schemaRaw = rawJSONOrEmpty(input.Schema)
	}
	if err := ValidateSpecSchema(schemaRaw); err != nil {
		return utils.NewResponse(utils.CodeBadReq, err.Error(), nil)
	}
	pricingRaw := existing.PricingRules
	if len(bytes.TrimSpace(input.PricingRules)) > 0 {
		pricingRaw = rawJSONOrEmpty(input.PricingRules)
	}
	if err := ValidatePricingRules(pricingRaw); err != nil {
		return utils.NewResponse(utils.CodeBadReq, err.Error(), nil)
	}
	uiSchema := existing.UiSchema
	if len(bytes.TrimSpace(input.UiSchema)) > 0 {
		uiSchema = rawJSONOrEmpty(input.UiSchema)
	}
	metadata := existing.Metadata
	if len(bytes.TrimSpace(input.Metadata)) > 0 {
		metadata = rawJSONOrEmpty(input.Metadata)
	}
	isActive := existing.IsActive
	if input.IsActive != nil {
		isActive = *input.IsActive
	}
	updated, err := uc.repo.UpdateSpecTemplate(ctx, repository.UpdateSpecTemplateParams{
		ID:             id,
		OrganizationID: orgID,
		Name:           name,
		Description:    description,
		Schema:         schemaRaw,
		PricingRules:   pricingRaw,
		UiSchema:       uiSchema,
		IsActive:       isActive,
		Metadata:       metadata,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to update spec template: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "spec template updated", updated)
}

func (uc *SpecTemplateUseCase) DeleteSpecTemplate(ctx context.Context, orgID int32, id uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if _, err := uc.repo.GetSpecTemplateByID(ctx, repository.GetSpecTemplateByIDParams{ID: id, OrganizationID: orgID}); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "spec template not found", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load spec template: %v", err), nil)
	}
	if err := uc.repo.DeleteSpecTemplate(ctx, repository.DeleteSpecTemplateParams{ID: id, OrganizationID: orgID}); err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to delete spec template: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "spec template deleted", nil)
}

// -----------------------------------------------------
// Product spec links
// -----------------------------------------------------

func (uc *SpecTemplateUseCase) CreateProductSpecLink(ctx context.Context, input CreateProductSpecLinkInput) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if input.OrganizationID <= 0 || input.ProductID <= 0 || input.SpecTemplateID == uuid.Nil {
		return utils.NewResponse(utils.CodeBadReq, "organization_id, product_id and spec_template_id are required", nil)
	}
	product, err := uc.repo.GetProduct(ctx, input.ProductID)
	if err != nil || product.OrganizationID != input.OrganizationID {
		return utils.NewResponse(utils.CodeBadReq, "product not found in organization", nil)
	}
	if _, err := uc.repo.GetSpecTemplateByID(ctx, repository.GetSpecTemplateByIDParams{ID: input.SpecTemplateID, OrganizationID: input.OrganizationID}); err != nil {
		return utils.NewResponse(utils.CodeBadReq, "spec template not found in organization", nil)
	}
	var variantID pgtype.Int4
	if input.ProductVariantID != nil && *input.ProductVariantID > 0 {
		v, vErr := uc.repo.GetProductVariant(ctx, *input.ProductVariantID)
		if vErr != nil || v.ProductID != input.ProductID {
			return utils.NewResponse(utils.CodeBadReq, "product_variant_id does not belong to product", nil)
		}
		variantID = pgtype.Int4{Int32: *input.ProductVariantID, Valid: true}
	}
	var addonID pgtype.Int4
	if input.AddonServiceProductID != nil && *input.AddonServiceProductID > 0 {
		addon, aErr := uc.repo.GetProduct(ctx, *input.AddonServiceProductID)
		if aErr != nil || addon.OrganizationID != input.OrganizationID {
			return utils.NewResponse(utils.CodeBadReq, "addon_service_product_id not found in organization", nil)
		}
		addonID = pgtype.Int4{Int32: *input.AddonServiceProductID, Valid: true}
	}
	isActive := true
	if input.IsActive != nil {
		isActive = *input.IsActive
	}
	row, err := uc.repo.CreateProductSpecLink(ctx, repository.CreateProductSpecLinkParams{
		OrganizationID:        input.OrganizationID,
		ProductID:             input.ProductID,
		ProductVariantID:      variantID,
		SpecTemplateID:        input.SpecTemplateID,
		AddonServiceProductID: addonID,
		IsRequired:            input.IsRequired,
		IsActive:              isActive,
		SortOrder:             input.SortOrder,
		Metadata:              rawJSONOrEmpty(input.Metadata),
	})
	if err != nil {
		if isUniqueViolation(err) {
			return utils.NewResponse(utils.CodeConflict, "spec link already exists for this product/template scope", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to create product spec link: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeCreated, "product spec link created", row)
}

func (uc *SpecTemplateUseCase) ListProductSpecLinksByProduct(ctx context.Context, orgID, productID int32) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if orgID <= 0 || productID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "organization_id and product_id are required", nil)
	}
	rows, err := uc.repo.ListProductSpecLinksByProduct(ctx, repository.ListProductSpecLinksByProductParams{
		OrganizationID: orgID,
		ProductID:      productID,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to list product spec links: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "product spec links listed", rows)
}

func (uc *SpecTemplateUseCase) UpdateProductSpecLink(ctx context.Context, orgID int32, id uuid.UUID, input UpdateProductSpecLinkInput) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	existing, err := uc.repo.GetProductSpecLinkByID(ctx, repository.GetProductSpecLinkByIDParams{ID: id, OrganizationID: orgID})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "product spec link not found", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load product spec link: %v", err), nil)
	}
	addonID := existing.AddonServiceProductID
	if input.AddonServiceProductID != nil {
		if *input.AddonServiceProductID <= 0 {
			addonID = pgtype.Int4{}
		} else {
			addon, aErr := uc.repo.GetProduct(ctx, *input.AddonServiceProductID)
			if aErr != nil || addon.OrganizationID != orgID {
				return utils.NewResponse(utils.CodeBadReq, "addon_service_product_id not found in organization", nil)
			}
			addonID = pgtype.Int4{Int32: *input.AddonServiceProductID, Valid: true}
		}
	}
	isRequired := existing.IsRequired
	if input.IsRequired != nil {
		isRequired = *input.IsRequired
	}
	isActive := existing.IsActive
	if input.IsActive != nil {
		isActive = *input.IsActive
	}
	sortOrder := existing.SortOrder
	if input.SortOrder != nil {
		sortOrder = *input.SortOrder
	}
	metadata := existing.Metadata
	if len(bytes.TrimSpace(input.Metadata)) > 0 {
		metadata = rawJSONOrEmpty(input.Metadata)
	}
	updated, err := uc.repo.UpdateProductSpecLink(ctx, repository.UpdateProductSpecLinkParams{
		ID:                    id,
		OrganizationID:        orgID,
		AddonServiceProductID: addonID,
		IsRequired:            isRequired,
		IsActive:              isActive,
		SortOrder:             sortOrder,
		Metadata:              metadata,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to update product spec link: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "product spec link updated", updated)
}

func (uc *SpecTemplateUseCase) DeleteProductSpecLink(ctx context.Context, orgID int32, id uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if _, err := uc.repo.GetProductSpecLinkByID(ctx, repository.GetProductSpecLinkByIDParams{ID: id, OrganizationID: orgID}); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "product spec link not found", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load product spec link: %v", err), nil)
	}
	if err := uc.repo.DeleteProductSpecLink(ctx, repository.DeleteProductSpecLinkParams{ID: id, OrganizationID: orgID}); err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to delete product spec link: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "product spec link deleted", nil)
}

// -----------------------------------------------------
// Customer spec profiles
// -----------------------------------------------------

func (uc *SpecTemplateUseCase) CreateCustomerSpecProfile(ctx context.Context, input CreateCustomerSpecProfileInput) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if input.OrganizationID <= 0 || input.CustomerID == uuid.Nil || input.SpecTemplateID == uuid.Nil {
		return utils.NewResponse(utils.CodeBadReq, "organization_id, customer_id and spec_template_id are required", nil)
	}
	customer, err := uc.repo.GetCustomer(ctx, input.CustomerID)
	if err != nil || customer.OrganizationID != input.OrganizationID {
		return utils.NewResponse(utils.CodeBadReq, "customer not found in organization", nil)
	}
	template, err := uc.repo.GetSpecTemplateByID(ctx, repository.GetSpecTemplateByIDParams{ID: input.SpecTemplateID, OrganizationID: input.OrganizationID})
	if err != nil {
		return utils.NewResponse(utils.CodeBadReq, "spec template not found in organization", nil)
	}
	values, err := ValidateSpecValuesJSON(template.Schema, rawJSONOrEmpty(input.SpecValues))
	if err != nil {
		return utils.NewResponse(utils.CodeBadReq, err.Error(), nil)
	}
	valuesBytes, _ := json.Marshal(values)
	profileName := strings.TrimSpace(input.ProfileName)
	if profileName == "" {
		profileName = "Default"
	}
	var createdBy pgtype.Int4
	if input.CreatedBy != nil && *input.CreatedBy > 0 {
		createdBy = pgtype.Int4{Int32: *input.CreatedBy, Valid: true}
	}
	if input.IsDefault {
		if err := uc.repo.ClearDefaultCustomerSpecProfile(ctx, repository.ClearDefaultCustomerSpecProfileParams{
			OrganizationID: input.OrganizationID,
			CustomerID:     input.CustomerID,
			SpecTemplateID: input.SpecTemplateID,
			ID:             uuid.Nil,
		}); err != nil {
			return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to clear default spec profile: %v", err), nil)
		}
	}
	row, err := uc.repo.CreateCustomerSpecProfile(ctx, repository.CreateCustomerSpecProfileParams{
		OrganizationID: input.OrganizationID,
		CustomerID:     input.CustomerID,
		SpecTemplateID: input.SpecTemplateID,
		ProfileName:    profileName,
		SpecValues:     valuesBytes,
		IsDefault:      input.IsDefault,
		Metadata:       rawJSONOrEmpty(input.Metadata),
		CreatedBy:      createdBy,
	})
	if err != nil {
		if isUniqueViolation(err) {
			return utils.NewResponse(utils.CodeConflict, "customer spec profile with this name already exists for template", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to create customer spec profile: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeCreated, "customer spec profile created", row)
}

func (uc *SpecTemplateUseCase) ListCustomerSpecProfilesByCustomer(ctx context.Context, orgID int32, customerID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if orgID <= 0 || customerID == uuid.Nil {
		return utils.NewResponse(utils.CodeBadReq, "organization_id and customer_id are required", nil)
	}
	rows, err := uc.repo.ListCustomerSpecProfilesByCustomer(ctx, repository.ListCustomerSpecProfilesByCustomerParams{
		OrganizationID: orgID,
		CustomerID:     customerID,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to list customer spec profiles: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "customer spec profiles listed", rows)
}

func (uc *SpecTemplateUseCase) UpdateCustomerSpecProfile(ctx context.Context, orgID int32, id uuid.UUID, input UpdateCustomerSpecProfileInput) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	existing, err := uc.repo.GetCustomerSpecProfileByID(ctx, repository.GetCustomerSpecProfileByIDParams{ID: id, OrganizationID: orgID})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "customer spec profile not found", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load customer spec profile: %v", err), nil)
	}
	template, err := uc.repo.GetSpecTemplateByID(ctx, repository.GetSpecTemplateByIDParams{ID: existing.SpecTemplateID, OrganizationID: orgID})
	if err != nil {
		return utils.NewResponse(utils.CodeError, "spec template for profile no longer exists", nil)
	}
	specValues := existing.SpecValues
	if len(bytes.TrimSpace(input.SpecValues)) > 0 {
		values, vErr := ValidateSpecValuesJSON(template.Schema, rawJSONOrEmpty(input.SpecValues))
		if vErr != nil {
			return utils.NewResponse(utils.CodeBadReq, vErr.Error(), nil)
		}
		specValues, _ = json.Marshal(values)
	}
	profileName := existing.ProfileName
	if input.ProfileName != nil && strings.TrimSpace(*input.ProfileName) != "" {
		profileName = strings.TrimSpace(*input.ProfileName)
	}
	isDefault := existing.IsDefault
	if input.IsDefault != nil {
		isDefault = *input.IsDefault
	}
	metadata := existing.Metadata
	if len(bytes.TrimSpace(input.Metadata)) > 0 {
		metadata = rawJSONOrEmpty(input.Metadata)
	}
	if isDefault {
		if err := uc.repo.ClearDefaultCustomerSpecProfile(ctx, repository.ClearDefaultCustomerSpecProfileParams{
			OrganizationID: orgID,
			CustomerID:     existing.CustomerID,
			SpecTemplateID: existing.SpecTemplateID,
			ID:             existing.ID,
		}); err != nil {
			return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to clear default spec profile: %v", err), nil)
		}
	}
	updated, err := uc.repo.UpdateCustomerSpecProfile(ctx, repository.UpdateCustomerSpecProfileParams{
		ID:             id,
		OrganizationID: orgID,
		ProfileName:    profileName,
		SpecValues:     specValues,
		IsDefault:      isDefault,
		Metadata:       metadata,
	})
	if err != nil {
		if isUniqueViolation(err) {
			return utils.NewResponse(utils.CodeConflict, "customer spec profile with this name already exists for template", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to update customer spec profile: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "customer spec profile updated", updated)
}

func (uc *SpecTemplateUseCase) DeleteCustomerSpecProfile(ctx context.Context, orgID int32, id uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if _, err := uc.repo.GetCustomerSpecProfileByID(ctx, repository.GetCustomerSpecProfileByIDParams{ID: id, OrganizationID: orgID}); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "customer spec profile not found", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load customer spec profile: %v", err), nil)
	}
	if err := uc.repo.DeleteCustomerSpecProfile(ctx, repository.DeleteCustomerSpecProfileParams{ID: id, OrganizationID: orgID}); err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to delete customer spec profile: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "customer spec profile deleted", nil)
}
