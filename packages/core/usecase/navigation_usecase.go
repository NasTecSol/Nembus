package usecase

import (
	"context"
	"encoding/json"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"
)

type NavigationUseCase struct {
	repo *repository.Queries
}

// NewNavigationUseCase creates a new navigation use case without a repository
// Repository will be injected per request via SetRepository
func NewNavigationUseCase() *NavigationUseCase {
	return &NavigationUseCase{}
}

// SetRepository sets the repository for this request
func (uc *NavigationUseCase) SetRepository(repo *repository.Queries) {
	uc.repo = repo
}

// GetUserNavigation fetches complete navigation structure for a user
func (uc *NavigationUseCase) GetUserNavigation(ctx context.Context, userID int32) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	navigation, err := uc.repo.GetCompleteNavigationByUserID(ctx, userID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	user, err := uc.repo.GetUser(ctx, userID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	organization, err := uc.repo.GetOrganization(ctx, user.OrganizationID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	// Return only the organization UI preference here; other organization
	// metadata can contain settings that are not needed by the navigation UI.
	metadata := map[string]json.RawMessage{}
	var organizationMetadata map[string]json.RawMessage
	if len(organization.Metadata) > 0 && json.Unmarshal(organization.Metadata, &organizationMetadata) == nil {
		if uiTheme, ok := organizationMetadata["ui_theme"]; ok {
			metadata["ui_theme"] = uiTheme
		}
	}

	response := utils.NewResponse(utils.CodeOK, "navigation fetched successfully", navigation)
	response.Metadata = metadata
	return response
}

// GetNavigationByRoleCode fetches complete navigation structure for a given role code
func (uc *NavigationUseCase) GetNavigationByRoleCode(ctx context.Context, roleCode string) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeNotFound, "repository not set", nil)
	}

	navigation, err := uc.repo.GetCompleteNavigationByRoleCode(ctx, roleCode)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	return utils.NewResponse(utils.CodeOK, "navigation fetched successfully", navigation)
}
