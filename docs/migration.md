# Migration guide

## Upgrading from 1.1

These changes apply to deployments that sign in, through EGO or Keycloak. Deployments with no identity provider are unaffected.

### EGO sign-in is removed {#ego-removed}

**What changed:** Keycloak is the only sign-in Stage offers. `NEXT_PUBLIC_AUTH_PROVIDER` takes `keycloak`, or is left unset for a deployment without sign-in, and Stage refuses to start with any other value. These variables are no longer read: `NEXT_PUBLIC_EGO_API_ROOT`, `NEXT_PUBLIC_EGO_CLIENT_ID`, `EGO_PUBLIC_KEY`, `NEXT_PUBLIC_SSO_PROVIDERS` and `ACCESSTOKEN_ENCRYPTION_SECRET`. A session someone held through EGO before the upgrade ends, and they are asked to sign in again.

**How to tell you are affected:** your deployment sets `NEXT_PUBLIC_AUTH_PROVIDER=ego`, or sets the EGO variables above without `NEXT_PUBLIC_AUTH_PROVIDER`, as releases before it existed did. With `ego` set, Stage stops at startup with an error beginning "Stage cannot start: NEXT_PUBLIC_AUTH_PROVIDER must be keycloak or unset".

**What to do:** switch the deployment to Keycloak before taking this release:

1. In your Keycloak realm, create a confidential OpenID Connect client for Stage with the standard flow, a redirect URI of `<your Stage address>/api/auth/callback/keycloak`, and an audience mapper naming each service Stage calls with the person's token, such as Arranger.
2. Set `NEXT_PUBLIC_AUTH_PROVIDER=keycloak`, `NEXT_PUBLIC_KEYCLOAK_HOST`, `NEXT_PUBLIC_KEYCLOAK_REALM` and `NEXT_PUBLIC_KEYCLOAK_CLIENT_ID`.
3. Supply `KEYCLOAK_CLIENT_SECRET` and a `SESSION_ENCRYPTION_SECRET` of at least 32 characters, as [Keycloak sign-in requires its secrets](#keycloak-secrets) describes.
4. Set `NEXTAUTH_URL` so its origin is the one people open Stage at, as [NEXTAUTH_URL's origin must be the one people use](#public-origin) describes.
5. Remove the EGO variables listed above.

People sign in with their Keycloak accounts afterwards. API tokens issued through EGO are not carried over, and Keycloak deployments issue none until Usher's integration, as [API tokens are not issued in Keycloak deployments](#keycloak-api-tokens) describes.

### Keycloak sign-in requires its secrets {#keycloak-secrets}

**What changed:** with Keycloak sign-in, Stage refuses to start unless `KEYCLOAK_CLIENT_SECRET` is set and `SESSION_ENCRYPTION_SECRET` is set to at least 32 characters. Neither has a built-in default.

**How to tell you are affected:** Stage stops at startup with an error beginning "Stage cannot start with Keycloak sign-in", naming each missing or short secret.

**What to do:** set `KEYCLOAK_CLIENT_SECRET` to the secret Keycloak generated for Stage's client, and `SESSION_ENCRYPTION_SECRET` to a random value of at least 32 characters, for example from `openssl rand -base64 48`. Changing the session secret signs everyone out of Stage. Each secret's requirements and the cost of changing it: [Secrets](./secrets.md).

### API tokens are not issued in Keycloak deployments {#keycloak-api-tokens}

**What changed:** Keycloak is used for identity only. Stage requests no permissions from Keycloak, the session sent to the browser carries no tokens or scopes, and the protected proxy forwards no request to Keycloak's token endpoint: the page never obtains a token. So in Keycloak deployments the API-token page no longer offers to generate a token, and the proxy refuses requests to create one. Listing and revoking existing tokens still work. `NEXT_PUBLIC_KEYCLOAK_PERMISSION_AUDIENCE` is no longer read.

**How to tell you are affected:** the API-token page shows that API tokens are unavailable with Keycloak sign-in, and has no button to generate one.

**What to do:** nothing in Stage's configuration restores it. API tokens for Keycloak deployments return with Overture's access-control service, Usher. Meanwhile, revoke any token you no longer need from the same page. Deployments that issue API tokens through Stage should stay on EGO, or on Stage 1.1, until then.

### NEXTAUTH_URL's origin must be the one people use {#public-origin}

**What changed:** the protected proxy forwards a request with a body, or any method other than GET and HEAD, only when its `Origin` matches the origin of `NEXTAUTH_URL`. Other requests are answered 403 `origin_not_allowed`. `NEXTAUTH_URL_INTERNAL` is not used for this check.

**How to tell you are affected:** signed in, searches and downloads fail with 403, and the server log shows `proxy.origin_refused`. A reason of `origin_mismatch` means `NEXTAUTH_URL` names a different scheme, host or port than the browser's address bar; `public_url_missing` means it is unset.

**What to do:** set `NEXTAUTH_URL` so its origin (scheme, host and port) is the one people open Stage at, such as `https://portal.example.org/api/auth`. Set `NEXTAUTH_URL_INTERNAL` separately if Stage's server reaches itself at a different address.

### Signed-in sessions end after 30 minutes idle {#session-idle-limit}

**What changed:** a signed-in session ends after 30 minutes without activity, matching Keycloak's default session idle limit; it was one hour. Stage also renews Keycloak tokens on the server while the session is in use, and ends the session when Keycloak no longer accepts it.

**How to tell you are affected:** people are signed out after 30 idle minutes. On a page that needs sign-in, they return to the sign-in page with a notice that their session expired.

**What to do:** set `SESSION_IDLE_TIMEOUT_SECONDS` to match your Keycloak realm's SSO session idle limit, if it differs from 30 minutes.

### Keycloak sign-in runs one copy of Stage {#single-replica}

**What changed:** Stage renews Keycloak tokens on the server, and separate copies of Stage do not share their renewals. Where the realm rotates refresh tokens (Keycloak's Revoke Refresh Token), two copies renewing one session end it, so a deployment signing in through Keycloak runs a single replica. Running more needs a gateway that pins each session to one copy, or renewals coordinated through a store the copies share: [Run one copy of Stage](./deployment.md#single-replica).

**How to tell you are affected:** your deployment runs more than one replica of Stage, or scales it automatically. People are signed out unexpectedly while using the portal.

**What to do:** run one replica, and turn off automatic scaling for Stage, unless your gateway pins each session to one copy as [Run one copy of Stage](./deployment.md#single-replica) describes.
