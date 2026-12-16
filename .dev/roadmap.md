# Roadmap

## Active

### Usher integration: replace EGO, and adopt Usher for access control
Stage is the first integration target for Usher (Overture's access authorization service), proven in
overture-dev before the work carries to iMicroSeq's portal-ui. Keycloak sign-in, server-side renewal
and sign-out are built, and so is searching as the signed-in person, apart from the explorer steps
still open below. The order of what remains follows the iMicroSeq epics: login and logout
(imicroseq/roadmap#182) first, then study management (imicroseq/roadmap#225).

- **Move the demo.overture.bio portals to Keycloak.** Stage no longer offers EGO sign-in, and the
  production `stage` and `stage-iobio` deployments in `overture/infra` still sign in through EGO, on
  pinned images. Each needs a Keycloak client, its secrets and a `NEXTAUTH_URL` before it takes a
  Stage release without EGO, as `docs/migration.md` lists. Usher consumes the subject Keycloak
  provides, so a stable `sub` is what these portals need from the switch.
- **Show a person their own access from Usher.** Built: the profile lists the person's accepted
  grants, with those waiting for their answer above them, from Usher's Management API through the
  protected proxy. Still open: the permissions enforced by data services arrive in a JWE never
  decrypted by the browser, so showing those, rather than the grants on record, goes through a
  server-side Bridge, which the shared session package can host.
- **Add an access-management surface, consumed rather than built.** Usher ships this as a reusable
  UI package and Stage takes it as a dependency. Stage's requirements of that package, the reference
  implementation it is modelled on, and what is settled versus open: `.dev/docs/usher/access-management-ui.md`.
- **Supply the management screens' labels from configuration.** Stage passes the management UI no
  vocabulary, so its screens say "resource", where portal-ui's study management, which they are to
  replace, says "Study" and "Data Submitters". The labels come from configuration rather than code,
  since deployments name their data differently. How the host supplies them is still open in
  `.dev/docs/usher/access-management-ui.md`.
- **Offer the submitter role.** `MANAGEMENT_ROLES` in `components/pages/manage/index.tsx` offers owner
  and viewer. portal-ui's submitters map onto Usher's built-in `submitter` role, grantable by a platform
  administrator on any resource, as portal-ui's curators add submitters to any study. A
  submitter grant names a record category, or takes the instance's default when it names none, so its
  role option is marked as taking categories, or the package's prompt to choose one points at a choice
  not shown by the form. It gives write access only where the submission service checks it.
- **Search as the signed-in person.** Built: the explorer sends a signed-in person's Arranger calls
  with their access token, so an ushered Arranger answers with what they may reach. Still open: the
  session check before a download, which waits for an Arranger release carrying the Safari download
  fix. Plan:
  `.dev/docs/atlas/roadmap/explorer-identity.md`.
- **Step-up for management calls.** When Usher's Controller answers 401 with
  `insufficient_user_authentication`, the person signs in again through Keycloak with its
  `acr_values` and `max_age`, and returns to the form prefilled to press the action again. Nothing is
  replayed and no pending request is kept on the server. The form's state waits in sessionStorage,
  cleared once the form is shown again or abandoned, and never in a URL, `callbackUrl` or the
  authorize `state`: those reach Keycloak, proxy and server logs and browser history, and the form
  can hold email addresses. Waits for the confirmation level in Keycloak.
- **Adopt the shared session package.** Stage's session layer becomes a package also installed by the
  iMicroSeq portal, built in Usher's repository, with Stage as the source on its current internals and as
  its reviewer. Stage then replaces its own session code with the package. The package's shared
  server-side store for sessions and renewals is what lets Stage run more than one copy.
- **A fifth piece the developer expects to surface later**, not yet named.

The API-token surface on `/user` lists and revokes existing Keycloak API keys and issues none:
Keycloak is the identity provider only, so API tokens are postponed until after Usher's integration,
as `docs/migration.md` tells deployers.

### Move off Next.js; extract a generic Overture UI component library from this repo
Two linked initiatives: framework migration off Next.js (no replacement chosen yet, still open), and extracting a generic, reusable Overture UI component library published from this repo as its own package(s). Component foundation decided, August 2026: shadcn. Full reasoning, alternatives considered, and the packaging requirements a published UI package has to meet: `.dev/docs/atlas/roadmap/ui-component-library.md`. Storybook (component development/showcase in isolation, not a test runner) is a natural fit once this actually starts, worth deciding then, not before.

**A constraint on the migration window, surfaced September 2026 while specifying Usher's UI package.** Stage is on Emotion now and shadcn/Tailwind later, and the gap between those is long enough that Stage will adopt third-party Overture UI packages inside it. So any package Stage takes on during the window has to be themeable on both stacks, or it needs re-theming mid-migration. The interface that satisfies both is CSS custom properties: Tailwind v4 defines its theme as custom properties, shadcn's convention is CSS variables for colour, and Emotion styles can read `var(--x)`. A JS theme object, which is what Stage and Arranger use today, is the one option that is stack-specific. This applies to packages Stage consumes and equally to the library extracted from this repo, since its consumers will be on mixed stacks for the same reason.

**The window has a React constraint too.** Stage runs React 18 and installs with npm, which refuses a package whose peer range excludes the host's React. So a package Stage adopts has to declare and work on React 18. Lyric's UI package declares `^18.3.0`, which includes it.

**Leaving Next.js means building a session layer, because NextAuth is the whole of the current one.** Surfaced October 2026. NextAuth owns sign-in, the OAuth exchange with Keycloak, token refresh, session encryption and sign-out, so whatever replaces Next.js has to provide all of it, directly or through a backend-for-frontend, which Usher's design names as the end state for both portals.

What that layer must do, in short: the browser holds no token, encrypted or not, only an opaque session reference into a server-side store. Refresh happens on the server ahead of expiry, one refresh at a time per session, and a failed refresh ends the session. Every secret fails closed. The session never outlives Keycloak's own. And a 401 from an ushered application is read as "this token is no good", not as a reason to fall back to anonymous.

**These are a design constraint on the move, not a description of a layer to port.** Three of the rules were decided for iMicroSeq's portal and adopted for Stage on 2026-10-20: the sign-in token is kept out of what page scripts can read and refreshed before it expires, a session whose refresh fails ends, and the browser receives no token. It matters beyond Stage because iMicroSeq's portal is moving onto Stage's pattern. The rules and each one's standing: `.dev/docs/atlas/roadmap/session-layer.md`.

**The browser holding no token waits for this move.** Today pages read no token, but the session
cookie carries the tokens, encrypted with a key only Stage's server holds. Closing that inside
NextAuth would need a database and a rebuild of the renewal, all of it discarded at the move, so it
is built with the replacement instead. The exposure meanwhile: a copied cookie's refresh token keeps
working until Keycloak's session ends.

**Open: whether Stage renders on the server after the move.** The developer leans against it. Without server rendering there is no hydration step to keep matched, and the session layer above needs a server, not server rendering. What it would give up is a server-rendered first paint.

---

## Backlog

### Add Playwright for real-browser coverage, alongside Jest
Idea, not yet designed: Jest only covers pure logic here (co-located `.test.ts` files), nothing exercises an actual rendered page against a real backend. Raised 2026-08-11 after a real gap: the Arranger catalogue picker's wiring was verified correct via `tsc`/Jest/direct API checks, but whether it actually renders in a browser was never confirmed the same session, since no real-browser tooling was available (`chromium-cli` not installed, Playwright not a dependency here or globally). Not a replacement for Jest, a different layer: real network calls, real rendering, screenshots, the kind of thing only a live browser check catches.

Open, needs deciding before adopting: which flows get E2E coverage first (the explorer page's config/catalogue-resolution states seem like the obvious starting candidate, given today's incident), whether it runs in CI or stays a local/manual verification tool for now, and against which backend (a real dev deployment vs. the local `dev-services` mock stack).

### Canary deployment on Overture dependency pre-releases
Idea, not yet designed: use npm `next` dist-tags as the trigger for automatically deploying a canary build of Stage. When a dependency Stage consumes publishes a `next` prerelease (e.g. Arranger pushing to `main` and publishing `arranger-components@next`), that would trigger a Jenkins build of Stage against the `next` version, deployed to a separate, alternate pod in overture-dev, not the regular stable dev deployment. This surfaces integration breakage against upstream `main` well before that dependency actually cuts a release, instead of finding out only once a new version lands in `package.json` here.

Not Arranger-specific: the same mechanism should apply to any Overture dependency Stage takes on, current or future, including Usher (once its Stage-side plugin exists) and the generic Overture UI component library above.

Open, needs research before building anything:
- What actually fires the Jenkins build: a registry webhook, a scheduled poll of `npm view <pkg> dist-tags next`, or the dependency's own CI calling into Jenkins directly.
- How the canary pod is provisioned in overture-dev without disturbing the stable deployment: separate Helm release name, separate ingress host, lifecycle/cleanup policy.
- Where this job definition lives: Stage's own `Jenkinsfile`, or a shared job in `config-jenkins-instances` since it would eventually cover multiple dependencies and possibly multiple consuming apps.
- How a canary failure gets surfaced to whoever needs to act on it.

---

## Completed

<!-- Move items here once shipped -->
