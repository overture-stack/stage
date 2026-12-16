# Deployment

## Configuration {#configuration}

Each feature below is on or off according to the settings Stage finds when it starts. A combination listed under "Stage refuses to start when" stops Stage before it serves a request, with an error naming what is missing. An empty value counts as not set.

| Feature | Settings | On when | Off when | Stage refuses to start when |
|---|---|---|---|---|
| Sign-in | `NEXT_PUBLIC_KEYCLOAK_HOST`, `NEXT_PUBLIC_KEYCLOAK_REALM`, `NEXT_PUBLIC_KEYCLOAK_CLIENT_ID`, `KEYCLOAK_CLIENT_SECRET`, and with sign-in on `SESSION_ENCRYPTION_SECRET` | All four Keycloak settings are set | None of the four is set | Some but not all of the four are set; or sign-in is on and `SESSION_ENCRYPTION_SECRET` is missing or shorter than 32 characters |
| Management | `NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED`, and with management on `USHER_MANAGEMENT_API_URL` | `NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED` is `true` or `1`, in any letter case, surrounding spaces ignored | `NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED` is unset, empty, `false` or `0`; any other value also leaves management off, and Stage logs a warning at startup naming the variable and the values it accepts | Management is on and `USHER_MANAGEMENT_API_URL` is unset or empty; or management is on and sign-in is off |

With sign-in off, Stage hides its login and profile controls, its `/login` and `/user` pages answer 404, and no secret is required. Each secret's use and the cost of changing it: [Secrets](./secrets.md).

Stage no longer reads the EGO variables `NEXT_PUBLIC_EGO_API_ROOT`, `NEXT_PUBLIC_EGO_CLIENT_ID`, `EGO_PUBLIC_KEY` and `NEXT_PUBLIC_SSO_PROVIDERS`. One still set does not stop Stage; it logs a warning at startup naming the variable, as [EGO sign-in is removed](./migration.md#ego-removed) describes.

With management off, Stage shows no Manage link and no grants on the profile page, the `/manage` pages and the management sign-in routes answer 404, and the protected proxy forwards nothing to the Management API. `USHER_MANAGEMENT_API_URL` may be set or unset then, and nothing about management is required.

## Run one copy of Stage {#single-replica}

With Keycloak sign-in, run Stage as a single replica.

Stage renews each signed-in person's Keycloak tokens on the server. Where the realm rotates refresh tokens (Keycloak's Revoke Refresh Token), a refresh token presented after it has been replaced is refused as a reuse, and the person's session ends. One copy of Stage makes requests that arrive together wait for the renewal already in progress, so each session is renewed once. Separate copies cannot see each other's renewals: two of them can renew the same session with the same refresh token, and the second renewal ends it.

Each copy also keeps its management sign-ins in its own memory. A request that reaches another copy, or arrives after a restart, needs a new management sign-in.

Running more than one copy needs one of these:

- a gateway that sends every request from one browser session to the same copy (Gateway API session persistence), so that copy's renewal coordination covers the session again. The pin must carry no session content.
- renewals coordinated through a store the copies share. Stage does not provide one today.

During a rolling update the old and new copies briefly run together, so a session renewed in that window can end, and the person signs in again. With session persistence, a copy going away has the same effect on the sessions pinned to it.

Deployments without sign-in are unaffected.

## Pass encoded slashes through unchanged {#encoded-slashes}

With management on, check that every proxy between the browser and Stage, and between Stage and Usher's Controller, passes an encoded `/` (`%2F`) through unchanged. Management API paths can carry one inside a parameter. A proxy that refuses such a path, or decodes it, refuses or misroutes that request.
