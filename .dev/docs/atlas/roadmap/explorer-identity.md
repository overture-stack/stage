# Explorer: searching as the signed-in person

The explorer has to send a signed-in person's Arranger calls with their access token, so an ushered Arranger can answer with what that person may reach. This page is the plan for Stage's side. It lands as its own change, after an ushered Arranger is available in dev, with Usher's review.

## Requirements

1. **Signed in, the explorer uses the protected proxy; signed out, the public one.** For every catalogue: Stage does not need to know which catalogues an Arranger enforces access on, and an Arranger without Usher ignores the token.
2. **Each Arranger request carries exactly one credential**: `Authorization: Bearer` with the access token, renewed before it expires. Never the ID or refresh token, never a token in a URL, and nothing when nobody is signed in. GraphQL and downloads alike.
3. **A signed-in session is never silently downgraded to anonymous.** An ended session signs the person out. Keycloak being unavailable with the access token expired is shown as that, with an offer to continue signed out.
4. **Nothing fetched under one identity outlives it on screen.** When the session's subject changes (signed in to signed out, the reverse, or one person to another), everything the explorer fetched is dropped and fetched again through the right proxy, including any cached response. That covers a session ending on its own, by expiry or by Keycloak ending it, as well as a sign-out, and it happens without the person reloading the page.
5. **A download checks the session first.** Read the session right before the download is submitted; if it has ended, sign out instead of downloading.
6. **The proxy decides its own cross-origin policy.** Upstream `Access-Control-*` headers are withheld from relayed responses.
7. **A 401 is final after the one forced renewal.** The proxy, not the page, retries: after a renewal that gives a new access token, it sends the request once more and relays that answer. When an access token is refused again after the forced renewal, the explorer shows the refusal, keeps the session, and sends nothing more until the access token changes. A 403 is shown as a refusal too. Test: requests after the renewal are bounded at one retry.
8. **Reduced results say so.** A response carrying `Usher-Suspended: true` shows a notice that results are limited while access checks are unavailable.

## Steps

| # | Change | Where | Test |
|---|---|---|---|
| 1 | Pick the route from the live session | `global/hooks/useArrangerProxyPath.ts`, used by the fetcher, the table's `apiHost` and catalogue introspection | Signed in gives the protected route; signed out, loading or ended gives the public one |
| 2 | Act on the proxy's answers. A marked `session_ended` signs out. A 503 `identity_provider_unavailable` shows a notice offering to continue signed out. | Generalize `signOutIfSessionEnded` to take a status and a header lookup, so axios errors can use it; call it from the fetcher's `onError` and the introspection `catch` | Each answer leads to its action; an upstream's own 401 changes nothing |
| 3 | Key everything the explorer fetched to the subject | Create the fetcher per subject and route, and give `ArrangerDataProvider` a `key` of the subject, so its state remounts | After a sign-out broadcast from another tab, and after the session ends on its own, rows fetched while signed in are no longer shown, and the explorer loads again as anonymous with no errors and no reload |
| 4 | Check the session before a download | Find where arranger-components submits the download form and whether Stage can intercept it; if not, wrap the export action | An ended session signs out and submits nothing |
| 5 | Withhold `Access-Control-*` | `WITHHELD_HEADERS` in `global/utils/protectedProxyAuth.ts` | Added to the existing withheld-headers test |
| 6 | Local configuration for the end-to-end run, with placeholders only | `docs/setup.md`, "Signing in through a shared Keycloak", used with overture-dev's `stage-local` client | None |

Step 4 reads the session with `getSession()` right before the download form is submitted, and signs out instead of submitting when it has ended. The download form is arranger-components'; Stage needs a release carrying Arranger's fix for downloads in Safari.

Recheck on a production build, or with the sign-in page already compiled: an ended session detected on a page's first request signs the person out without a second reload. In a dev server the redirect can fail on an on-demand compile; treat it as a defect only if it fails outside dev.

## Seeing a grant's effect

No page change is needed to start. The explorer already shows row counts and rows, so a grants file that makes one record visible only with a grant shows the effect directly: the count changes when the grant changes. Consider a "searching as" indicator later, if the difference between signed-in and signed-out results needs explaining to people.

## Watch during the run

What the Bridge answers, and what reaches the page, for:

- a refused identity: a 401 `invalid_token` should end the session through the forced renewal if Keycloak agrees; otherwise the proxy resends once with the renewed token, and only a second refusal reaches the page;
- the mock Controller being unreachable.

Both feed iMicroSeq portal-ui's port of this pattern, so record what the run shows in `session-layer.md`.
