# Deployment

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

With `USHER_MANAGEMENT_API_URL` set, check that every proxy between the browser and Stage, and between Stage and Usher's Controller, passes an encoded `/` (`%2F`) through unchanged. Management API paths can carry one inside a parameter. A proxy that refuses such a path, or decodes it, refuses or misroutes that request.
