package usecase

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/jackc/pgx/v5"
)

type OrgPolicyOutput struct {
	DefinitionID   int32           `json:"definition_id"`
	PolicyKey      string          `json:"policy_key"`
	Domain         string          `json:"domain"`
	Name           string          `json:"name"`
	Description    string          `json:"description"`
	ValueType      string          `json:"value_type"`
	DefaultValue   json.RawMessage `json:"default_value"`
	OverrideLevel  string          `json:"override_level"`
	EffectiveValue json.RawMessage `json:"effective_value"`
	CatalogOrigin  string          `json:"catalog_origin"`
	IsCustomized   bool            `json:"is_customized"`
	UpdatedAt      *string         `json:"updated_at,omitempty"`
}

type OrgPoliciesUseCase struct{}

func NewOrgPoliciesUseCase() *OrgPoliciesUseCase {
	return &OrgPoliciesUseCase{}
}

// ValidatePolicyValue verifies raw JSON conforms to policy_definitions.value_type.
func ValidatePolicyValue(valueType string, raw json.RawMessage) (json.RawMessage, error) {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || string(trimmed) == "null" || !json.Valid(trimmed) {
		return nil, fmt.Errorf("policy value must be valid non-null JSON")
	}
	vt := strings.ToLower(strings.TrimSpace(valueType))
	switch vt {
	case "boolean", "bool":
		var v bool
		if err := json.Unmarshal(trimmed, &v); err != nil {
			return nil, fmt.Errorf("expected boolean value")
		}
	case "number", "decimal", "float":
		var v float64
		if err := json.Unmarshal(trimmed, &v); err != nil || math.IsNaN(v) || math.IsInf(v, 0) {
			return nil, fmt.Errorf("expected numeric value")
		}
	case "integer", "int":
		var v float64
		if err := json.Unmarshal(trimmed, &v); err != nil || math.IsNaN(v) || math.IsInf(v, 0) || math.Trunc(v) != v {
			return nil, fmt.Errorf("expected integer value")
		}
	case "string":
		var v string
		if err := json.Unmarshal(trimmed, &v); err != nil {
			return nil, fmt.Errorf("expected string value")
		}
	case "array", "string_array":
		var v []any
		if err := json.Unmarshal(trimmed, &v); err != nil {
			return nil, fmt.Errorf("expected JSON array value")
		}
	case "json", "object":
		var v map[string]any
		if err := json.Unmarshal(trimmed, &v); err != nil {
			return nil, fmt.Errorf("expected JSON object value")
		}
	}
	return json.RawMessage(trimmed), nil
}

func (u *OrgPoliciesUseCase) ListOrgPolicies(ctx context.Context, repo *repository.Queries, orgID int32) ([]OrgPolicyOutput, error) {
	if repo == nil || orgID <= 0 {
		return nil, fmt.Errorf("repository and valid organization_id are required")
	}
	rows, err := repo.ListOrgPoliciesWithDefinitions(ctx, orgID)
	if err != nil {
		return nil, fmt.Errorf("list organization policies: %w", err)
	}
	out := make([]OrgPolicyOutput, 0, len(rows))
	for _, r := range rows {
		var updatedPtr *string
		if r.UpdatedAt.Valid {
			s := r.UpdatedAt.Time.UTC().Format(time.RFC3339)
			updatedPtr = &s
		}
		out = append(out, OrgPolicyOutput{
			DefinitionID:   r.DefinitionID,
			PolicyKey:      r.PolicyKey,
			Domain:         r.Domain,
			Name:           r.Name,
			Description:    r.Description,
			ValueType:      r.ValueType,
			DefaultValue:   r.DefaultValue,
			OverrideLevel:  r.OverrideLevel,
			EffectiveValue: r.EffectiveValue,
			CatalogOrigin:  r.CatalogOrigin,
			IsCustomized:   r.IsCustomized,
			UpdatedAt:      updatedPtr,
		})
	}
	return out, nil
}

func (u *OrgPoliciesUseCase) UpdateOrgPolicy(
	ctx context.Context,
	repo *repository.Queries,
	orgID int32,
	policyKey string,
	rawValue json.RawMessage,
) (*OrgPolicyOutput, error) {
	key := strings.TrimSpace(policyKey)
	if repo == nil || orgID <= 0 || key == "" {
		return nil, fmt.Errorf("repository, organization_id, and policy_key are required")
	}
	def, err := repo.GetPolicyDefinitionByKey(ctx, key)
	if err != nil {
		return nil, fmt.Errorf("policy definition %q not found: %w", key, err)
	}
	validated, err := ValidatePolicyValue(def.ValueType, rawValue)
	if err != nil {
		return nil, fmt.Errorf("invalid value for %q: %w", key, err)
	}

	updated, err := repo.UpdateOrgPolicyByKey(ctx, repository.UpdateOrgPolicyByKeyParams{
		OrganizationID: orgID,
		PolicyKey:      key,
		Value:          validated,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		updated, err = repo.InsertOrgPolicy(ctx, repository.InsertOrgPolicyParams{
			OrganizationID:     orgID,
			PolicyDefinitionID: def.ID,
			PolicyKey:          key,
			Value:              validated,
		})
	}
	if err != nil {
		return nil, fmt.Errorf("persist policy %q: %w", key, err)
	}

	updatedAt := updated.UpdatedAt.UTC().Format(time.RFC3339)
	return &OrgPolicyOutput{
		DefinitionID:   def.ID,
		PolicyKey:      def.Key,
		Domain:         def.Domain,
		Name:           def.Name,
		Description:    def.Description,
		ValueType:      def.ValueType,
		DefaultValue:   def.DefaultValue,
		OverrideLevel:  def.OverrideLevel,
		EffectiveValue: updated.Value,
		CatalogOrigin:  updated.CatalogOrigin,
		IsCustomized:   updated.IsCustomized,
		UpdatedAt:      &updatedAt,
	}, nil
}
