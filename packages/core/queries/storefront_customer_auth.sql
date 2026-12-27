-- name: CreateCustomerAddress :one
INSERT INTO customer_addresses (
    organization_id,
    customer_id,
    address_type,
    street,
    city,
    state,
    zip_code,
    country_code,
    is_primary,
    is_verified,
    metadata
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11
) RETURNING *;

-- name: GetCustomerAddress :one
SELECT * FROM customer_addresses
WHERE id = $1;

-- name: ListCustomerAddresses :many
SELECT * FROM customer_addresses
WHERE organization_id = $1 AND customer_id = $2
ORDER BY is_primary DESC, created_at;

-- name: UpdateCustomerAddressVerified :one
UPDATE customer_addresses
SET is_verified = $2,
    metadata = $3
WHERE id = $1
RETURNING *;

-- name: CreateCustomerOTPChallenge :one
INSERT INTO customer_otp_challenges (
    organization_id,
    customer_id,
    challenge,
    expires_at,
    attempts,
    max_attempts
) VALUES (
    $1, $2, $3, $4, $5, $6
) RETURNING *;

-- name: GetCustomerOTPChallenge :one
SELECT * FROM customer_otp_challenges
WHERE organization_id = $1 AND customer_id = $2 AND challenge = $3;

-- name: ListCustomerOTPChallenges :many
SELECT * FROM customer_otp_challenges
WHERE organization_id = $1 AND customer_id = $2
ORDER BY created_at DESC;

-- name: UpdateCustomerOTPAttempt :one
UPDATE customer_otp_challenges
SET attempts = $3,
    is_verified = $4,
    updated_at = CURRENT_TIMESTAMP
WHERE organization_id = $1 AND customer_id = $2 AND challenge = $5
RETURNING *;

-- name: InvalidateCustomerOTPChallenges :exec
DELETE FROM customer_otp_challenges
WHERE organization_id = $1 AND customer_id = $2;

-- name: CreateCustomerSession :one
INSERT INTO customer_sessions (
    organization_id,
    customer_id,
    session_token,
    refresh_token,
    ip_address,
    user_agent,
    expires_at
) VALUES (
    $1, $2, $3, $4, $5, $6, $7
) RETURNING *;

-- name: GetCustomerSession :one
SELECT * FROM customer_sessions
WHERE session_token = $1;

-- name: ListCustomerSessions :many
SELECT * FROM customer_sessions
WHERE organization_id = $1 AND customer_id = $2
ORDER BY created_at DESC;

-- name: InvalidateCustomerSession :exec
DELETE FROM customer_sessions
WHERE session_token = $1;

-- name: RefreshCustomerSession :one
UPDATE customer_sessions
SET refresh_token = $2,
    expires_at = $3,
    updated_at = CURRENT_TIMESTAMP
WHERE session_token = $1
RETURNING *;

-- name: GetCustomerByOrganizationID :one
SELECT id, customer_code, name, email, phone_e164, origin_channel, is_active, phone_verified_at, last_storefront_login_at, metadata
FROM customers
WHERE organization_id = $1
LIMIT 1;