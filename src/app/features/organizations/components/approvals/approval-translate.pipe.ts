import { ChangeDetectorRef, Pipe } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

// Localize the built-in preview catalog while preserving user-entered content.
const previewTextKeys: Record<string, string> = {
  Approvals: 'APPROVALS.APPROVALS',
  'Pending Approval': 'APPROVALS.PENDING_APPROVAL',
  'My Requests': 'APPROVALS.MY_REQUESTS',
  'Approval History': 'APPROVALS.APPROVAL_HISTORY',
  'Review proposed changes before they reach your live operations.':
    'APPROVALS.REVIEW_PROPOSED_CHANGES_BEFORE_THEY_REACH_YOUR_LIVE_OPERATIONS',
  'Track your proposals, reviewer feedback, and application status.':
    'APPROVALS.TRACK_YOUR_PROPOSALS_REVIEWER_FEEDBACK_AND_APPLICATION_STATUS',
  'Explore past decisions and the outcome of approved changes.':
    'APPROVALS.EXPLORE_PAST_DECISIONS_AND_THE_OUTCOME_OF_APPROVED_CHANGES',
  'Approval screens': 'APPROVALS.APPROVAL_SCREENS',
  'Sample data preview.': 'APPROVALS.SAMPLE_DATA_PREVIEW',
  'Actions update this demo only and reset on browser refresh. Live approvals and operational changes are not connected.':
    'APPROVALS.ACTIONS_UPDATE_THIS_DEMO_ONLY_AND_RESET_ON_BROWSER_REFRESH_LIVE_APPROVALS_AND_OPERATIONAL_CHANGES_ARE_NOT_CONNECTED',
  'Dismiss notification': 'APPROVALS.DISMISS_NOTIFICATION',
  'Awaiting review': 'APPROVALS.AWAITING_REVIEW',
  'Proposals awaiting a decision': 'APPROVALS.PROPOSALS_AWAITING_A_DECISION',
  'High priority': 'APPROVALS.HIGH_PRIORITY',
  'Requests marked for urgent review':
    'APPROVALS.REQUESTS_MARKED_FOR_URGENT_REVIEW',
  'Domains represented': 'APPROVALS.DOMAINS_REPRESENTED',
  'Across inventory, purchasing, and sales':
    'APPROVALS.ACROSS_INVENTORY_PURCHASING_AND_SALES',
  'My proposals': 'APPROVALS.MY_PROPOSALS',
  'Completed decisions': 'APPROVALS.COMPLETED_DECISIONS',
  'Submitted by you': 'APPROVALS.SUBMITTED_BY_YOU',
  'Approved, rejected, or withdrawn':
    'APPROVALS.APPROVED_REJECTED_OR_WITHDRAWN',
  Approved: 'APPROVALS.APPROVED',
  'Waiting for a reviewer': 'APPROVALS.WAITING_FOR_A_REVIEWER',
  'Decision recorded by a reviewer':
    'APPROVALS.DECISION_RECORDED_BY_A_REVIEWER',
  Rejected: 'APPROVALS.REJECTED',
  'Application failures': 'APPROVALS.APPLICATION_FAILURES',
  'Open a request to read feedback':
    'APPROVALS.OPEN_A_REQUEST_TO_READ_FEEDBACK',
  'Approved changes needing attention':
    'APPROVALS.APPROVED_CHANGES_NEEDING_ATTENTION',
  'Review queue': 'APPROVALS.REVIEW_QUEUE',
  'Submitted requests': 'APPROVALS.SUBMITTED_REQUESTS',
  'Decision log': 'APPROVALS.DECISION_LOG',
  'Inspect each proposal and its approval rule before making a decision.':
    'APPROVALS.INSPECT_EACH_PROPOSAL_AND_ITS_APPROVAL_RULE_BEFORE_MAKING_A_DECISION',
  'Follow every request from submission to decision.':
    'APPROVALS.FOLLOW_EVERY_REQUEST_FROM_SUBMISSION_TO_DECISION',
  'Approval decisions and application results are tracked separately.':
    'APPROVALS.APPROVAL_DECISIONS_AND_APPLICATION_RESULTS_ARE_TRACKED_SEPARATELY',
  'Search requests': 'APPROVALS.SEARCH_REQUESTS',
  'Search reference, title, or requester...':
    'APPROVALS.SEARCH_REFERENCE_TITLE_OR_REQUESTER',
  'Filter by domain': 'APPROVALS.FILTER_BY_DOMAIN',
  'All domains': 'APPROVALS.ALL_DOMAINS',
  'Filter by decision': 'APPROVALS.FILTER_BY_DECISION',
  'All decisions': 'APPROVALS.ALL_DECISIONS',
  'Filter by application status': 'APPROVALS.FILTER_BY_APPLICATION_STATUS',
  'All application results': 'APPROVALS.ALL_APPLICATION_RESULTS',
  Applied: 'APPROVALS.APPLIED',
  'Awaiting application': 'APPROVALS.AWAITING_APPLICATION',
  'Application failed': 'APPROVALS.APPLICATION_FAILED',
  'Not applied': 'APPROVALS.NOT_APPLIED',
  Request: 'APPROVALS.REQUEST',
  'Domain / location': 'APPROVALS.DOMAIN_LOCATION',
  'Reviewed by': 'APPROVALS.REVIEWED_BY',
  'Requested by': 'APPROVALS.REQUESTED_BY',
  'Decision date': 'APPROVALS.DECISION_DATE',
  Submitted: 'APPROVALS.SUBMITTED',
  Priority: 'APPROVALS.PRIORITY',
  'Decision / application': 'APPROVALS.DECISION_APPLICATION',
  Action: 'APPROVALS.ACTION',
  You: 'APPROVALS.YOU',
  'Team member': 'APPROVALS.TEAM_MEMBER',
  Review: 'APPROVALS.REVIEW',
  'View details': 'APPROVALS.VIEW_DETAILS',
  'No matching requests': 'APPROVALS.NO_MATCHING_REQUESTS',
  'You are all caught up': 'APPROVALS.YOU_ARE_ALL_CAUGHT_UP',
  'No requests yet': 'APPROVALS.NO_REQUESTS_YET',
  'Try another search or clear your filters.':
    'APPROVALS.TRY_ANOTHER_SEARCH_OR_CLEAR_YOUR_FILTERS',
  'Requests will appear here as they move through the approval process.':
    'APPROVALS.REQUESTS_WILL_APPEAR_HERE_AS_THEY_MOVE_THROUGH_THE_APPROVAL_PROCESS',
  'Clear filters': 'APPROVALS.CLEAR_FILTERS',
  'All dates shown in Pakistan time':
    'APPROVALS.ALL_DATES_SHOWN_IN_PAKISTAN_TIME',
  'Request overview': 'APPROVALS.REQUEST_OVERVIEW',
  Location: 'APPROVALS.LOCATION',
  'Reason for request': 'APPROVALS.REASON_FOR_REQUEST',
  'Proposed changes': 'APPROVALS.PROPOSED_CHANGES',
  'Compare the existing state with the submitted proposal.':
    'APPROVALS.COMPARE_THE_EXISTING_STATE_WITH_THE_SUBMITTED_PROPOSAL',
  'Item / field': 'APPROVALS.ITEM_FIELD',
  'Current state': 'APPROVALS.CURRENT_STATE',
  'Proposed change': 'APPROVALS.PROPOSED_CHANGE',
  Activity: 'APPROVALS.ACTIVITY',
  'Request submitted': 'APPROVALS.REQUEST_SUBMITTED',
  'The proposed change has not been applied.':
    'APPROVALS.THE_PROPOSED_CHANGE_HAS_NOT_BEEN_APPLIED',
  'Approved in this preview. Waiting for application; no live changes have been made.':
    'APPROVALS.APPROVED_IN_THIS_PREVIEW_WAITING_FOR_APPLICATION_NO_LIVE_CHANGES_HAVE_BEEN_MADE',
  'Approval rule': 'APPROVALS.APPROVAL_RULE',
  Policy: 'APPROVALS.POLICY',
  'Reviewer role': 'APPROVALS.REVIEWER_ROLE',
  'Application status': 'APPROVALS.APPLICATION_STATUS',
  'Proposals are held for review. Rejected or withdrawn requests leave live operations unchanged.':
    'APPROVALS.PROPOSALS_ARE_HELD_FOR_REVIEW_REJECTED_OR_WITHDRAWN_REQUESTS_LEAVE_LIVE_OPERATIONS_UNCHANGED',
  'Review decision': 'APPROVALS.REVIEW_DECISION',
  'Approval authorizes this proposal for application.':
    'APPROVALS.APPROVAL_AUTHORIZES_THIS_PROPOSAL_FOR_APPLICATION',
  'Reviewer note': 'APPROVALS.REVIEWER_NOTE',
  'Required when rejecting a request.':
    'APPROVALS.REQUIRED_WHEN_REJECTING_A_REQUEST',
  'Add context for your decision...': 'APPROVALS.ADD_CONTEXT_FOR_YOUR_DECISION',
  'Approve request': 'APPROVALS.APPROVE_REQUEST',
  'Reject request': 'APPROVALS.REJECT_REQUEST',
  'You submitted this request. Another reviewer must make the decision.':
    'APPROVALS.YOU_SUBMITTED_THIS_REQUEST_ANOTHER_REVIEWER_MUST_MAKE_THE_DECISION',
  'Withdraw request': 'APPROVALS.WITHDRAW_REQUEST',
  'Withdraw this proposal if it no longer needs review.':
    'APPROVALS.WITHDRAW_THIS_PROPOSAL_IF_IT_NO_LONGER_NEEDS_REVIEW',
  Reason: 'APPROVALS.REASON',
  'Explain why you are withdrawing...':
    'APPROVALS.EXPLAIN_WHY_YOU_ARE_WITHDRAWING',
  'You cannot approve or reject your own request.':
    'APPROVALS.YOU_CANNOT_APPROVE_OR_REJECT_YOUR_OWN_REQUEST',
  'Enter a reason before rejecting this request.':
    'APPROVALS.ENTER_A_REASON_BEFORE_REJECTING_THIS_REQUEST',
  'Enter a reason to withdraw your pending request.':
    'APPROVALS.ENTER_A_REASON_TO_WITHDRAW_YOUR_PENDING_REQUEST',
  'Organization Policy': 'APPROVALS.ORGANIZATION_POLICY',
  'Approval Policies': 'APPROVALS.APPROVAL_POLICIES',
  'Set the rules for when sensitive actions need a second pair of eyes.':
    'APPROVALS.SET_THE_RULES_FOR_WHEN_SENSITIVE_ACTIONS_NEED_A_SECOND_PAIR_OF_EYES',
  'Create policy': 'APPROVALS.CREATE_POLICY',
  'Changes stay on this screen and reset when you leave. Live approvals are not connected yet.':
    'APPROVALS.CHANGES_STAY_ON_THIS_SCREEN_AND_RESET_WHEN_YOU_LEAVE_LIVE_APPROVALS_ARE_NOT_CONNECTED_YET',
  'Active policies': 'APPROVALS.ACTIVE_POLICIES',
  'Mandatory review': 'APPROVALS.MANDATORY_REVIEW',
  'Approval required for every request':
    'APPROVALS.APPROVAL_REQUIRED_FOR_EVERY_REQUEST',
  'Threshold rules': 'APPROVALS.THRESHOLD_RULES',
  'Review when a configured limit is met':
    'APPROVALS.REVIEW_WHEN_A_CONFIGURED_LIMIT_IS_MET',
  'Policy library': 'APPROVALS.POLICY_LIBRARY',
  'Manage review rules across your organization.':
    'APPROVALS.MANAGE_REVIEW_RULES_ACROSS_YOUR_ORGANIZATION',
  'Search policies': 'APPROVALS.SEARCH_POLICIES',
  'Search policies or reviewers...': 'APPROVALS.SEARCH_POLICIES_OR_REVIEWERS',
  'Filter by status': 'APPROVALS.FILTER_BY_STATUS',
  'All statuses': 'APPROVALS.ALL_STATUSES',
  Active: 'APPROVALS.ACTIVE',
  Inactive: 'APPROVALS.INACTIVE',
  'Policy / domain': 'APPROVALS.POLICY_DOMAIN',
  Reviewer: 'APPROVALS.REVIEWER',
  Status: 'APPROVALS.STATUS',
  Actions: 'APPROVALS.ACTIONS',
  Mandatory: 'APPROVALS.MANDATORY',
  'Threshold based': 'APPROVALS.THRESHOLD_BASED',
  'No self-approval': 'APPROVALS.NO_SELF_APPROVAL',
  'No policies found': 'APPROVALS.NO_POLICIES_FOUND',
  'Try a different search or clear your filters.':
    'APPROVALS.TRY_A_DIFFERENT_SEARCH_OR_CLEAR_YOUR_FILTERS',
  'Organization-wide rules': 'APPROVALS.ORGANIZATION_WIDE_RULES',
  'Review before action': 'APPROVALS.REVIEW_BEFORE_ACTION',
  'Keep operational changes under control with a consistent approval process.':
    'APPROVALS.KEEP_OPERATIONAL_CHANGES_UNDER_CONTROL_WITH_A_CONSISTENT_APPROVAL_PROCESS',
  Propose: 'APPROVALS.PROPOSE',
  'Staff submit a change for review.':
    'APPROVALS.STAFF_SUBMIT_A_CHANGE_FOR_REVIEW',
  'The assigned reviewer approves or rejects it.':
    'APPROVALS.THE_ASSIGNED_REVIEWER_APPROVES_OR_REJECTS_IT',
  Apply: 'APPROVALS.APPLY',
  'Approved changes take effect; rejected changes leave live data untouched.':
    'APPROVALS.APPROVED_CHANGES_TAKE_EFFECT_REJECTED_CHANGES_LEAVE_LIVE_DATA_UNTOUCHED',
  'One policy framework for transfers, purchasing, receipts, pricing, and overselling.':
    'APPROVALS.ONE_POLICY_FRAMEWORK_FOR_TRANSFERS_PURCHASING_RECEIPTS_PRICING_AND_OVERSELLING',
  'Back to approval policies': 'APPROVALS.BACK_TO_APPROVAL_POLICIES',
  'Edit Policy': 'APPROVALS.EDIT_POLICY',
  'Create Policy': 'APPROVALS.CREATE_POLICY',
  'Configure approval rules and reviewer responsibilities for your organization.':
    'APPROVALS.CONFIGURE_APPROVAL_RULES_AND_REVIEWER_RESPONSIBILITIES_FOR_YOUR_ORGANIZATION',
  Cancel: 'APPROVALS.CANCEL',
  'Update policy': 'APPROVALS.UPDATE_POLICY',
  'Save policy': 'APPROVALS.SAVE_POLICY',
  'General Information': 'APPROVALS.GENERAL_INFORMATION',
  'Policy name': 'APPROVALS.POLICY_NAME',
  'e.g. Purchase order spending limit':
    'APPROVALS.E_G_PURCHASE_ORDER_SPENDING_LIMIT',
  Domain: 'APPROVALS.DOMAIN',
  'Approval Rules': 'APPROVALS.APPROVAL_RULES',
  'When is approval required?': 'APPROVALS.WHEN_IS_APPROVAL_REQUIRED',
  'Every request': 'APPROVALS.EVERY_REQUEST',
  'Require review for all actions in this domain.':
    'APPROVALS.REQUIRE_REVIEW_FOR_ALL_ACTIONS_IN_THIS_DOMAIN',
  'When a threshold is met': 'APPROVALS.WHEN_A_THRESHOLD_IS_MET',
  'Allow actions below the configured limit.':
    'APPROVALS.ALLOW_ACTIONS_BELOW_THE_CONFIGURED_LIMIT',
  'Reviewer & Controls': 'APPROVALS.REVIEWER_CONTROLS',
  'Reviewer permissions': 'APPROVALS.REVIEWER_PERMISSIONS',
  'Select the permissions that authorize reviewing this policy.':
    'APPROVALS.SELECT_THE_PERMISSIONS_THAT_AUTHORIZE_REVIEWING_THIS_POLICY',
  'Create permission': 'APPROVALS.CREATE_PERMISSION',
  'Reviewers need the selected role and at least one selected permission. Creating a permission does not assign it to a role.':
    'APPROVALS.REVIEWERS_NEED_THE_SELECTED_ROLE_AND_AT_LEAST_ONE_SELECTED_PERMISSION_CREATING_A_PERMISSION_DOES_NOT_ASSIGN_IT_TO_A_ROLE',
  'Search permissions by name or code...':
    'APPROVALS.SEARCH_PERMISSIONS_BY_NAME_OR_CODE',
  'Search reviewer permissions': 'APPROVALS.SEARCH_REVIEWER_PERMISSIONS',
  'No matching permissions. Try another search or create a permission.':
    'APPROVALS.NO_MATCHING_PERMISSIONS_TRY_ANOTHER_SEARCH_OR_CREATE_A_PERMISSION',
  'Create reviewer permission': 'APPROVALS.CREATE_REVIEWER_PERMISSION',
  'The new permission will be added to this sample catalog and selected for your policy.':
    'APPROVALS.THE_NEW_PERMISSION_WILL_BE_ADDED_TO_THIS_SAMPLE_CATALOG_AND_SELECTED_FOR_YOUR_POLICY',
  'Permission name': 'APPROVALS.PERMISSION_NAME',
  'e.g. Approve high-value purchase orders':
    'APPROVALS.E_G_APPROVE_HIGH_VALUE_PURCHASE_ORDERS',
  'Permission code': 'APPROVALS.PERMISSION_CODE',
  'e.g. purchase_orders:approve': 'APPROVALS.E_G_PURCHASE_ORDERS_APPROVE',
  'Use a unique domain:action code.':
    'APPROVALS.USE_A_UNIQUE_DOMAIN_ACTION_CODE',
  Description: 'APPROVALS.DESCRIPTION',
  'Describe what this permission allows...':
    'APPROVALS.DESCRIBE_WHAT_THIS_PERMISSION_ALLOWS',
  'Cancel permission': 'APPROVALS.CANCEL_PERMISSION',
  'Create & select': 'APPROVALS.CREATE_SELECT',
  'Prevent self-approval': 'APPROVALS.PREVENT_SELF_APPROVAL',
  'The requester must be different from the reviewer.':
    'APPROVALS.THE_REQUESTER_MUST_BE_DIFFERENT_FROM_THE_REVIEWER',
  'Enable this policy': 'APPROVALS.ENABLE_THIS_POLICY',
  'Apply this rule to new requests.':
    'APPROVALS.APPLY_THIS_RULE_TO_NEW_REQUESTS',
  'Policy Preview': 'APPROVALS.POLICY_PREVIEW',
  'Review how this policy will apply before saving.':
    'APPROVALS.REVIEW_HOW_THIS_POLICY_WILL_APPLY_BEFORE_SAVING',
  'Untitled policy': 'APPROVALS.UNTITLED_POLICY',
  'Reviewer permissions · match any':
    'APPROVALS.REVIEWER_PERMISSIONS_MATCH_ANY',
  'Select a reviewer permission': 'APPROVALS.SELECT_A_REVIEWER_PERMISSION',
  'Self-approval is not permitted.': 'APPROVALS.SELF_APPROVAL_IS_NOT_PERMITTED',
  'After approval': 'APPROVALS.AFTER_APPROVAL',
  'Every request requires approval':
    'APPROVALS.EVERY_REQUEST_REQUIRES_APPROVAL',
  'Transfer Requests': 'APPROVALS.TRANSFER_REQUESTS',
  'Purchase Orders': 'APPROVALS.PURCHASE_ORDERS',
  'Goods Receipts': 'APPROVALS.GOODS_RECEIPTS',
  'Price Changes': 'APPROVALS.PRICE_CHANGES',
  'Oversell Invoices': 'APPROVALS.OVERSELL_INVOICES',
  'Inter-store and warehouse stock movements':
    'APPROVALS.INTER_STORE_AND_WAREHOUSE_STOCK_MOVEMENTS',
  'Requested quantity exceeds': 'APPROVALS.REQUESTED_QUANTITY_EXCEEDS',
  units: 'APPROVALS.UNITS',
  'Stock can be reserved and dispatched.':
    'APPROVALS.STOCK_CAN_BE_RESERVED_AND_DISPATCHED',
  'Vendor orders and financial commitments':
    'APPROVALS.VENDOR_ORDERS_AND_FINANCIAL_COMMITMENTS',
  'Order total is at least': 'APPROVALS.ORDER_TOTAL_IS_AT_LEAST',
  SAR: 'APPROVALS.SAR',
  'The purchase order can be issued to the supplier.':
    'APPROVALS.THE_PURCHASE_ORDER_CAN_BE_ISSUED_TO_THE_SUPPLIER',
  'Dock receipts, damage, and delivery discrepancies':
    'APPROVALS.DOCK_RECEIPTS_DAMAGE_AND_DELIVERY_DISCREPANCIES',
  'Discrepancy or damage rate exceeds':
    'APPROVALS.DISCREPANCY_OR_DAMAGE_RATE_EXCEEDS',
  'The receipt can be posted to inventory.':
    'APPROVALS.THE_RECEIPT_CAN_BE_POSTED_TO_INVENTORY',
  'Single and bulk product price adjustments':
    'APPROVALS.SINGLE_AND_BULK_PRODUCT_PRICE_ADJUSTMENTS',
  'Absolute price change exceeds': 'APPROVALS.ABSOLUTE_PRICE_CHANGE_EXCEEDS',
  'Approved product prices can take effect.':
    'APPROVALS.APPROVED_PRODUCT_PRICES_CAN_TAKE_EFFECT',
  'Sales exceeding available inventory':
    'APPROVALS.SALES_EXCEEDING_AVAILABLE_INVENTORY',
  'Shortage quantity exceeds': 'APPROVALS.SHORTAGE_QUANTITY_EXCEEDS',
  'The stock override can be applied to the sale.':
    'APPROVALS.THE_STOCK_OVERRIDE_CAN_BE_APPLIED_TO_THE_SALE',
  'Inventory Manager': 'APPROVALS.INVENTORY_MANAGER',
  'Procurement Manager': 'APPROVALS.PROCUREMENT_MANAGER',
  'Warehouse Supervisor': 'APPROVALS.WAREHOUSE_SUPERVISOR',
  'Pricing Manager': 'APPROVALS.PRICING_MANAGER',
  'Sales Supervisor': 'APPROVALS.SALES_SUPERVISOR',
  'Organization Administrator': 'APPROVALS.ORGANIZATION_ADMINISTRATOR',
  'Stock transfer review': 'APPROVALS.STOCK_TRANSFER_REVIEW',
  'Purchase order spending limit': 'APPROVALS.PURCHASE_ORDER_SPENDING_LIMIT',
  'Goods receipt verification': 'APPROVALS.GOODS_RECEIPT_VERIFICATION',
  'Product price protection': 'APPROVALS.PRODUCT_PRICE_PROTECTION',
  'Negative stock authorization': 'APPROVALS.NEGATIVE_STOCK_AUTHORIZATION',
  'Approve stock transfers': 'APPROVALS.APPROVE_STOCK_TRANSFERS',
  'Review and approve inter-store or warehouse transfers.':
    'APPROVALS.REVIEW_AND_APPROVE_INTER_STORE_OR_WAREHOUSE_TRANSFERS',
  'Approve purchase orders': 'APPROVALS.APPROVE_PURCHASE_ORDERS',
  'Review vendor orders and spending commitments.':
    'APPROVALS.REVIEW_VENDOR_ORDERS_AND_SPENDING_COMMITMENTS',
  'Approve goods receipts': 'APPROVALS.APPROVE_GOODS_RECEIPTS',
  'Review receipts before inventory posting.':
    'APPROVALS.REVIEW_RECEIPTS_BEFORE_INVENTORY_POSTING',
  'Approve price changes': 'APPROVALS.APPROVE_PRICE_CHANGES',
  'Authorize single and bulk price adjustments.':
    'APPROVALS.AUTHORIZE_SINGLE_AND_BULK_PRICE_ADJUSTMENTS',
  'Approve oversell invoices': 'APPROVALS.APPROVE_OVERSELL_INVOICES',
  'Authorize sales requiring a stock override.':
    'APPROVALS.AUTHORIZE_SALES_REQUIRING_A_STOCK_OVERRIDE',
  'Manage organization approvals': 'APPROVALS.MANAGE_ORGANIZATION_APPROVALS',
  'Manage organization approval configuration.':
    'APPROVALS.MANAGE_ORGANIZATION_APPROVAL_CONFIGURATION',
  'Approve policy requests': 'APPROVALS.APPROVE_POLICY_REQUESTS',
  'Enter a permission name of up to 120 characters.':
    'APPROVALS.ENTER_A_PERMISSION_NAME_OF_UP_TO_120_CHARACTERS',
  'Use a permission code like purchase_orders:approve (up to 120 characters).':
    'APPROVALS.USE_A_PERMISSION_CODE_LIKE_PURCHASE_ORDERS_APPROVE_UP_TO_120_CHARACTERS',
  'This permission code already exists. Select the existing permission or use another code.':
    'APPROVALS.THIS_PERMISSION_CODE_ALREADY_EXISTS_SELECT_THE_EXISTING_PERMISSION_OR_USE_ANOTHER_CODE',
  'Enter a policy name.': 'APPROVALS.ENTER_A_POLICY_NAME',
  'Create the new permission or cancel it before saving the policy.':
    'APPROVALS.CREATE_THE_NEW_PERMISSION_OR_CANCEL_IT_BEFORE_SAVING_THE_POLICY',
  'Select at least one reviewer permission.':
    'APPROVALS.SELECT_AT_LEAST_ONE_REVIEWER_PERMISSION',
  'Enter a valid threshold of zero or greater.':
    'APPROVALS.ENTER_A_VALID_THRESHOLD_OF_ZERO_OR_GREATER',
  'Pending review': 'APPROVALS.PENDING_REVIEW',
  Cancelled: 'APPROVALS.CANCELLED',
  Normal: 'APPROVALS.NORMAL',
  High: 'APPROVALS.HIGH',
  PKT: 'APPROVALS.PKT',
  'Approved in sample preview.': 'APPROVALS.APPROVED_IN_SAMPLE_PREVIEW',
  'Replenish Riyadh branch stock': 'APPROVALS.REPLENISH_RIYADH_BRANCH_STOCK',
  'Central Warehouse → Riyadh': 'APPROVALS.CENTRAL_WAREHOUSE_RIYADH',
  'The branch needs additional stock for the weekend promotion.':
    'APPROVALS.THE_BRANCH_NEEDS_ADDITIONAL_STOCK_FOR_THE_WEEKEND_PROMOTION',
  'Arabica coffee beans': 'APPROVALS.ARABICA_COFFEE_BEANS',
  'No stock reserved': 'APPROVALS.NO_STOCK_RESERVED',
  'Transfer 120 units': 'APPROVALS.TRANSFER_120_UNITS',
  Dispatch: 'APPROVALS.DISPATCH',
  'Not scheduled': 'APPROVALS.NOT_SCHEDULED',
  'Central Warehouse to Riyadh branch':
    'APPROVALS.CENTRAL_WAREHOUSE_TO_RIYADH_BRANCH',
  'Packaging supplier order': 'APPROVALS.PACKAGING_SUPPLIER_ORDER',
  'Head Office': 'APPROVALS.HEAD_OFFICE',
  'Restock packaging materials. The order exceeds the 500 SAR approval limit.':
    'APPROVALS.RESTOCK_PACKAGING_MATERIALS_THE_ORDER_EXCEEDS_THE_500_SAR_APPROVAL_LIMIT',
  Supplier: 'APPROVALS.SUPPLIER',
  'No order issued': 'APPROVALS.NO_ORDER_ISSUED',
  'Al Noor Packaging': 'APPROVALS.AL_NOOR_PACKAGING',
  'Order total': 'APPROVALS.ORDER_TOTAL',
  '0 SAR committed': 'APPROVALS.0_SAR_COMMITTED',
  '4,850 SAR': 'APPROVALS.4_850_SAR',
  Items: 'APPROVALS.ITEMS',
  'None ordered': 'APPROVALS.NONE_ORDERED',
  '1,000 takeaway boxes; 2,000 paper cups':
    'APPROVALS.1_000_TAKEAWAY_BOXES_2_000_PAPER_CUPS',
  'Review damaged delivery': 'APPROVALS.REVIEW_DAMAGED_DELIVERY',
  'Jeddah Warehouse': 'APPROVALS.JEDDAH_WAREHOUSE',
  'Six cartons arrived damaged. Please confirm the accepted quantity before posting.':
    'APPROVALS.SIX_CARTONS_ARRIVED_DAMAGED_PLEASE_CONFIRM_THE_ACCEPTED_QUANTITY_BEFORE_POSTING',
  'Expected delivery': 'APPROVALS.EXPECTED_DELIVERY',
  '100 cartons ordered': 'APPROVALS.100_CARTONS_ORDERED',
  '100 cartons received': 'APPROVALS.100_CARTONS_RECEIVED',
  'Accepted quantity': 'APPROVALS.ACCEPTED_QUANTITY',
  'No receipt posted': 'APPROVALS.NO_RECEIPT_POSTED',
  '94 cartons': 'APPROVALS.94_CARTONS',
  'Damaged quantity': 'APPROVALS.DAMAGED_QUANTITY',
  'Not recorded': 'APPROVALS.NOT_RECORDED',
  '6 cartons excluded from stock': 'APPROVALS.6_CARTONS_EXCLUDED_FROM_STOCK',
  'Update retail coffee prices': 'APPROVALS.UPDATE_RETAIL_COFFEE_PRICES',
  'All retail branches': 'APPROVALS.ALL_RETAIL_BRANCHES',
  'Supplier costs increased. Proposed adjustments exceed the 10% review threshold.':
    'APPROVALS.SUPPLIER_COSTS_INCREASED_PROPOSED_ADJUSTMENTS_EXCEED_THE_10_REVIEW_THRESHOLD',
  'Arabica beans · 1 kg': 'APPROVALS.ARABICA_BEANS_1_KG',
  '80 SAR': 'APPROVALS.80_SAR',
  '92 SAR (+15%)': 'APPROVALS.92_SAR_15',
  'House blend · 500 g': 'APPROVALS.HOUSE_BLEND_500_G',
  '40 SAR': 'APPROVALS.40_SAR',
  '46 SAR (+15%)': 'APPROVALS.46_SAR_15',
  'Authorize wholesale stock shortage':
    'APPROVALS.AUTHORIZE_WHOLESALE_STOCK_SHORTAGE',
  'Dammam Branch': 'APPROVALS.DAMMAM_BRANCH',
  'The customer requests 30 units; 18 are available. Replenishment is expected tomorrow.':
    'APPROVALS.THE_CUSTOMER_REQUESTS_30_UNITS_18_ARE_AVAILABLE_REPLENISHMENT_IS_EXPECTED_TOMORROW',
  'Requested quantity': 'APPROVALS.REQUESTED_QUANTITY',
  '18 units available': 'APPROVALS.18_UNITS_AVAILABLE',
  'Sell 30 units': 'APPROVALS.SELL_30_UNITS',
  'Stock override': 'APPROVALS.STOCK_OVERRIDE',
  'Negative stock blocked': 'APPROVALS.NEGATIVE_STOCK_BLOCKED',
  'Permit shortage of 12 units': 'APPROVALS.PERMIT_SHORTAGE_OF_12_UNITS',
  'Branch inventory transfer': 'APPROVALS.BRANCH_INVENTORY_TRANSFER',
  'Riyadh → Dammam': 'APPROVALS.RIYADH_DAMMAM',
  'Balance stock between branches.': 'APPROVALS.BALANCE_STOCK_BETWEEN_BRANCHES',
  'Transfer quantity': 'APPROVALS.TRANSFER_QUANTITY',
  'No reservation': 'APPROVALS.NO_RESERVATION',
  '45 units reserved for transfer': 'APPROVALS.45_UNITS_RESERVED_FOR_TRANSFER',
  'Branch stock levels verified. Approved.':
    'APPROVALS.BRANCH_STOCK_LEVELS_VERIFIED_APPROVED',
  'Sample transfer reservation completed.':
    'APPROVALS.SAMPLE_TRANSFER_RESERVATION_COMPLETED',
  'Premium blend price adjustment': 'APPROVALS.PREMIUM_BLEND_PRICE_ADJUSTMENT',
  'Align prices with the premium range.':
    'APPROVALS.ALIGN_PRICES_WITH_THE_PREMIUM_RANGE',
  'Premium blend · 1 kg': 'APPROVALS.PREMIUM_BLEND_1_KG',
  '100 SAR': 'APPROVALS.100_SAR',
  '125 SAR (+25%)': 'APPROVALS.125_SAR_25',
  'Please provide a supplier cost breakdown before proposing this increase.':
    'APPROVALS.PLEASE_PROVIDE_A_SUPPLIER_COST_BREAKDOWN_BEFORE_PROPOSING_THIS_INCREASE',
  'Supplier replenishment order': 'APPROVALS.SUPPLIER_REPLENISHMENT_ORDER',
  'Replenish essential supplies.': 'APPROVALS.REPLENISH_ESSENTIAL_SUPPLIES',
  '2,400 SAR': 'APPROVALS.2_400_SAR',
  'Budget available. Approved.': 'APPROVALS.BUDGET_AVAILABLE_APPROVED',
  'Sample failure: supplier account is inactive. The order was not issued.':
    'APPROVALS.SAMPLE_FAILURE_SUPPLIER_ACCOUNT_IS_INACTIVE_THE_ORDER_WAS_NOT_ISSUED',
  'Receive monthly supplies': 'APPROVALS.RECEIVE_MONTHLY_SUPPLIES',
  'Central Warehouse': 'APPROVALS.CENTRAL_WAREHOUSE',
  'Delivery verified against the purchase order.':
    'APPROVALS.DELIVERY_VERIFIED_AGAINST_THE_PURCHASE_ORDER',
  'Inventory receipt': 'APPROVALS.INVENTORY_RECEIPT',
  'Not posted': 'APPROVALS.NOT_POSTED',
  '200 units accepted': 'APPROVALS.200_UNITS_ACCEPTED',
  'Quantities match. No damage reported.':
    'APPROVALS.QUANTITIES_MATCH_NO_DAMAGE_REPORTED',
  'Sample receipt posted successfully.':
    'APPROVALS.SAMPLE_RECEIPT_POSTED_SUCCESSFULLY',
  'Seasonal price proposal': 'APPROVALS.SEASONAL_PRICE_PROPOSAL',
  'Riyadh Branch': 'APPROVALS.RIYADH_BRANCH',
  'Seasonal assortment update.': 'APPROVALS.SEASONAL_ASSORTMENT_UPDATE',
  'Seasonal blend': 'APPROVALS.SEASONAL_BLEND',
  '60 SAR': 'APPROVALS.60_SAR',
  '69 SAR (+15%)': 'APPROVALS.69_SAR_15',
  'Withdrawn because the promotion dates changed.':
    'APPROVALS.WITHDRAWN_BECAUSE_THE_PROMOTION_DATES_CHANGED',
};

export function approvalTranslationKey(value: string): string {
  return previewTextKeys[value] ?? value;
}

@Pipe({ name: 'approvalTranslate', standalone: true, pure: false })
export class ApprovalTranslatePipe extends TranslatePipe {
  constructor(translate: TranslateService, changeDetector: ChangeDetectorRef) {
    super(translate, changeDetector);
  }

  override transform(value: string | null | undefined, ...args: any[]): string {
    if (!value) return '';
    const translationKey = approvalTranslationKey(value);
    return translationKey.startsWith('APPROVALS.')
      ? super.transform(translationKey, ...args)
      : value;
  }
}
