# Setup

## Prerequisites

Before you begin, ensure you have the following installed on your system:

- [Node.js](https://nodejs.org/) (v16 or higher)
- [npm](https://www.npmjs.com/) (v8.3.0 or higher)
- [Docker](https://www.docker.com/) (v4.39.0 or higher), used to run the supporting services

## Developer Setup

Stage is the front-end scaffolding for an Overture portal. Its explorer page is assembled from Arranger's UI components, so the data table, facets, and query bar have nothing to render until an Arranger search API is behind them, and Arranger in turn needs a search engine to query. Those are the complementary services this guide starts: they are what feeds the Arranger component UI inside Stage. The repository ships them under `dev-services/`, so no other repository is required.

### Setting up complementary services

1.  Clone Stage and move into its directory:

    ```bash
    git clone https://github.com/overture-stack/stage.git
    cd stage
    ```

2.  Start the complementary services:

    ```bash
    cd dev-services
    make up
    ```

    <details>
    <summary>**Click here for a detailed breakdown**</summary>

    `make up` starts the two services Stage queries and loads mock ARGO clinical data into them, waiting until Arranger is actually serving the catalogue before it returns:

    | Service    | Port   | Description                   | Purpose in Stage Development                        |
    | ---------- | ------ | ----------------------------- | --------------------------------------------------- |
    | OpenSearch | `9200` | Search engine                 | Holds `donor-index`, the data Arranger reads        |
    | Arranger   | `5050` | GraphQL API for data querying | The search API your development server will talk to |

    A one-shot `setup` container applies the index template, creates `donor-index` with its `donor_centric` alias, and bulk-loads `data/donor.ndjson`. It is idempotent, so it skips work already done on subsequent starts.

    - Both services are bound to `127.0.0.1`, so they are reachable from your host but not from your network.
    - OpenSearch runs with its security plugin disabled, so no credentials are needed. Never disable security on anything network-exposed.
    - Stage itself is **not** containerized here. The copy you edit is the one you run in the next section.
    - The sample data is 373 mock ARGO clinical donor records, each carrying nested specimen, diagnosis, treatment, follow-up, and biomarker entities. The records and the Arranger catalogue configuration are taken from the Prelude `docs-demo/ai-assisted-data-discovery` demo, so a portal built here lines up with that one.
    - Arranger serves one catalogue per directory under `dev-services/configs/arranger`. With a single catalogue registered it mounts that catalogue at the root, `http://localhost:5050/graphql`, and only switches to `/<catalogue>/graphql` once more than one is registered. This stack ships one, named `donor`. Stage reads each catalogue's path from Arranger, so set `NEXT_PUBLIC_ARRANGER_API_URL` to Arranger's root, `http://localhost:5050`, however many catalogues are registered.
    - `make down` stops the services while keeping the loaded data, `make status` shows what is running, and `make logs` follows the Arranger and OpenSearch logs. `make reset` deletes the search engine volume, so the next `make up` reloads the data from scratch. `make` on its own lists every target.

    </details>

3.  Confirm Arranger is serving the catalogue before moving on:

    ```bash
    curl -s -X POST -H 'Content-Type: application/json' \
      -d '{"query":"{ records { hits { total } } }"}' \
      http://localhost:5050/graphql
    ```

    Expected result: `{"data":{"records":{"hits":{"total":373}}}}`.

### Running the Development Server

1.  Return to the repository root:

    ```bash
    cd ..
    ```

2.  Configure environment variables:

    ```bash
    cp .env.schema .env
    ```

    :::info

    Copy the `.env.schema` template to `.env` and populate it for your environment. A configuration that points Stage at the services started above looks like this:

         ```
          # Stage Variables
          NEXTAUTH_URL=http://localhost:3001/api/auth
          NEXT_PUBLIC_LAB_NAME=Stage Development Environment
          NEXT_PUBLIC_ADMIN_EMAIL=contact@overture.bio
          NEXT_PUBLIC_DEBUG=true

          # Auth: no Keycloak settings, because this stack ships no identity provider
          SESSION_ENCRYPTION_SECRET=this_is_a_super_secret_secret

          # Arranger Variables
          NEXT_PUBLIC_ARRANGER_API_URL=http://localhost:5050
          NEXT_PUBLIC_ARRANGER_CATALOGUES=
          NEXT_PUBLIC_ARRANGER_MANIFEST_COLUMNS=
         ```

         <details>
           <summary>**Click here for a detailed explanation of the Stage environment variables**</summary>
            - **Stage Variables**

               - `NEXTAUTH_URL`: Specifies the base URL for NextAuth.js, which handles authentication in Next.js applications. This setting is used to configure the authentication flow, including where to redirect users after successful authentication. It must match the port your development server runs on.
               - `NEXT_PUBLIC_LAB_NAME`: The name displayed in the top left of the portal interface. Feel free to customize this.
               - `NEXT_PUBLIC_ADMIN_EMAIL`: The email address of the administrator or support contact. This setting updates the help link found by default in the footer navigation of the portal interface.
               - `NEXT_PUBLIC_DEBUG`: Enables verbose client-side logging.

            - **Auth Variables**

               - This stack sets no Keycloak settings, so sign-in is off: Stage hides its login and profile controls, and its `/login` and `/user` pages answer 404, as [Configuration](./deployment.md#configuration) describes. To develop against Keycloak, follow [Signing in through a shared Keycloak](#signing-in-through-a-shared-keycloak).
               - `SESSION_ENCRYPTION_SECRET`: Encrypts the session cookie. With sign-in on it must be a random value of at least 32 characters. The placeholder above is shorter, which this stack allows only because sign-in is off.
               - What each secret requires in a deployment, and what changing one costs: [Secrets](./secrets.md).

            - **Arranger Variables**
               - `NEXT_PUBLIC_ARRANGER_API_URL`: The URL of the Arranger GraphQL API. The `dev-services` stack publishes Arranger on port `5050`.
               - `NEXT_PUBLIC_ARRANGER_CATALOGUES`: A comma-separated list restricting which catalogue(s) Stage considers, by catalogue ID or document type, when the Arranger server registers more than one. Leave empty for this stack, which registers only one catalogue (`donor`) and resolves it automatically.
               - `NEXT_PUBLIC_ARRANGER_MANIFEST_COLUMNS`: Lists the columns to be included in the manifest generated for download with Score. The `dev-services` stack includes no Score service, so this can be left empty.
         </details>

    :::

3.  Install the required npm packages:

    ```bash
    npm ci
    ```

    :::tip
    Ensure you are running Node.js v16 or higher. To check, you can run `node --version`. You should see something similar to the following:

    ```bash
    v16.14.0
    ```

    :::

4.  Start the Stage development server. Port `3001` is used here to leave `3000` free, since a local docs site or another portal commonly occupies it:

    ```bash
    npm run dev -- -p 3001
    ```

### Verification

After installation and configuration, verify that Stage is functioning correctly:

1. **Check the Stage UI**
   - Navigate to `http://localhost:3001` in a web browser.
   - Expected result: You should see the Stage front-end UI, served by your development server.
   - Troubleshooting:
     - Check your browser's console for error messages.
     - Verify that you're using the correct URL and port.

2. **Check the connection to Arranger**
   - Navigate to the portal's explorer page.
   - Expected result: The data table and facets populate with the mock ARGO donor records.
   - Troubleshooting:
     - Confirm Arranger is serving the catalogue, using the same query as step 3 above. `/ping` is not enough on its own: it answers even when the catalogue failed to mount.
     - Verify `NEXT_PUBLIC_ARRANGER_API_URL` matches this stack's Arranger port; if `NEXT_PUBLIC_ARRANGER_CATALOGUES` is set, confirm it names a catalogue ID or document type this stack actually registers, per `dev-services/configs/arranger/donor/base.json`.
     - Restart the development server after changing `.env`; Next.js reads these values at start-up.

3. **Check your theming changes apply**
   - Edit a value under `components/theme/` and save.
   - Expected result: The running server rebuilds and the change appears in the browser.

### Signing in through a shared Keycloak

Sign-in, the user profile page and API-key listing need an identity provider, which the `dev-services` stack does not include. Point a local Stage at a client your team registers in a shared development Keycloak, accepting sign-ins that return to `http://localhost:3000`. Because of that address, this setup runs on port `3000` rather than `3001`.

1. Add these to your `.env`, replacing each placeholder. Take the client secret from your team's secret store, and never commit it:

    ```
    NEXTAUTH_URL=http://localhost:3000/api/auth
    NEXT_PUBLIC_KEYCLOAK_HOST=<your Keycloak address>
    NEXT_PUBLIC_KEYCLOAK_REALM=<your realm>
    NEXT_PUBLIC_KEYCLOAK_CLIENT_ID=<your-local-client-id>
    KEYCLOAK_CLIENT_SECRET=<the client's secret>
    SESSION_ENCRYPTION_SECRET=<output of openssl rand -base64 48>
    ```

2. Start the development server on port `3000`:

    ```bash
    npm run dev
    ```

3. Open `http://localhost:3000`, press **Log in**, and sign in with your account in that realm.
   - Expected result: you return to the explorer signed in, and the explorer sends your searches through Stage's protected proxy with your access token.
   - Troubleshooting:
     - Stage stops at start-up naming a missing setting or secret: set every variable in the block above, as [Configuration](./deployment.md#configuration) lists.
     - Keycloak reports an invalid redirect URI: the server is not on port `3000`, or `NEXTAUTH_URL` names another address.
     - An Arranger that checks access answers 401: the client's access tokens must name that Arranger as an audience, which the client's audience mappers in Keycloak decide.
     - No Manage link appears: management is off until `NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED` is `true` and `USHER_MANAGEMENT_API_URL` is set, as [Configuration](./deployment.md#configuration) lists. A flag value Stage does not accept leaves management off, and the start-up log carries a `config.boolean_value_ignored` warning naming the variable.
     - Usher's management screens send you back to Keycloak and fail: add `http://localhost:3000/api/auth/management/callback` to the client's Valid redirect URIs, and add the `usher-management-api` client scope as Optional, not Default.
     - The first management sign-in after `npm run dev` starts returns an error: the development server compiles the sign-in routes on first use and forgets the sign-in in progress, so sign in to manage again.

What each secret requires, and what changing one costs: [Secrets](./secrets.md).

:::info Need Help?
If you encounter any issues or have questions about our API, please don't hesitate to reach out through our [**support page**](https://docs.overture.bio/community/support) or our [**discussion forum**](https://github.com/overture-stack/docs/discussions?discussions_q=).
:::

:::warning
This guide is meant to demonstrate the configuration and usage of Stage for development purposes and is not intended for production. If you ignore this warning and use this in any public or production environment, please remember to use appropriate security measures and configure your environment variables accordingly.
:::
