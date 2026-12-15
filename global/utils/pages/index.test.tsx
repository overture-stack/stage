import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { createPage } from './index';

// getConfig turns an unset Keycloak setting into an empty string.
const keycloakSettings = {
	NEXT_PUBLIC_KEYCLOAK_CLIENT_ID: 'webclient',
	NEXT_PUBLIC_KEYCLOAK_HOST: 'https://keycloak.example.org',
	NEXT_PUBLIC_KEYCLOAK_REALM: 'overture',
};
const noKeycloakSettings = {
	NEXT_PUBLIC_KEYCLOAK_CLIENT_ID: '',
	NEXT_PUBLIC_KEYCLOAK_HOST: '',
	NEXT_PUBLIC_KEYCLOAK_REALM: '',
};
let mockConfig: Record<string, string> = noKeycloakSettings;
jest.mock('../../config', () => ({
	getConfig: () => mockConfig,
}));
jest.mock('../../../components/pages/404', () => ({
	__esModule: true,
	default: () => <span>not found page</span>,
}));

const pageOwnProps = { greeting: 'hello from the page' };
const Content = ({ greeting }: { greeting?: string }) => <span>{greeting ?? 'no props'}</span>;

const renderPage = (page: ReturnType<ReturnType<typeof createPage>>, props: object) =>
	renderToStaticMarkup(React.createElement(page, props));

const serverContext = () => {
	const res = { statusCode: 200 };
	return { ctx: { res } as any, res };
};

describe('createPage for a page not found with sign-in off', () => {
	const buildPage = (isPublic?: boolean) =>
		createPage({
			getInitialProps: jest.fn(async () => pageOwnProps),
			isPublic,
			notFoundWithSignInOff: true,
		})(Content);

	describe('when no Keycloak settings are present', () => {
		beforeEach(() => {
			mockConfig = noKeycloakSettings;
		});

		it('answers a direct request with status 404', async () => {
			const { ctx, res } = serverContext();

			await buildPage().getInitialProps(ctx);

			expect(res.statusCode).toBe(404);
		});

		it('renders the not-found page for a direct request', async () => {
			const page = buildPage();

			const props = await page.getInitialProps(serverContext().ctx);

			expect(renderPage(page, props)).toBe('<span>not found page</span>');
		});

		it('renders the not-found page on client-side navigation, where there is no response to set a status on', async () => {
			const page = buildPage();

			const props = await page.getInitialProps({} as any);

			expect(renderPage(page, props)).toBe('<span>not found page</span>');
		});

		it("does not run the page's own data loading", async () => {
			const getInitialProps = jest.fn(async () => pageOwnProps);
			const page = createPage({ getInitialProps, notFoundWithSignInOff: true })(Content);

			await page.getInitialProps(serverContext().ctx);

			expect(getInitialProps).not.toHaveBeenCalled();
		});

		it('answers 404 even for a page marked public', async () => {
			const { ctx, res } = serverContext();

			await buildPage(true).getInitialProps(ctx);

			expect(res.statusCode).toBe(404);
		});
	});

	describe('when the Keycloak settings are present', () => {
		beforeEach(() => {
			mockConfig = keycloakSettings;
		});

		it('leaves the response status alone', async () => {
			const { ctx, res } = serverContext();

			await buildPage().getInitialProps(ctx);

			expect(res.statusCode).toBe(200);
		});

		it("returns the props from the page's own data loading", async () => {
			const props = await buildPage().getInitialProps(serverContext().ctx);

			expect(props).toEqual(pageOwnProps);
		});

		it('renders the page with those props', async () => {
			const page = buildPage();

			const props = await page.getInitialProps(serverContext().ctx);

			expect(renderPage(page, props)).toBe('<span>hello from the page</span>');
		});

		it('keeps a page marked public public', () => {
			expect(buildPage(true).isPublic).toBe(true);
		});

		it('keeps a page not marked public protected', () => {
			expect(buildPage().isPublic).toBe(false);
		});
	});
});

describe('createPage for a page kept with sign-in off', () => {
	beforeEach(() => {
		mockConfig = noKeycloakSettings;
	});

	it('leaves the response status alone while sign-in is off', async () => {
		const page = createPage({ getInitialProps: async () => pageOwnProps, isPublic: true })(Content);
		const { ctx, res } = serverContext();

		await page.getInitialProps(ctx);

		expect(res.statusCode).toBe(200);
	});

	it('returns the props of the page while sign-in is off', async () => {
		const page = createPage({ getInitialProps: async () => pageOwnProps, isPublic: true })(Content);

		const props = await page.getInitialProps(serverContext().ctx);

		expect(props).toEqual(pageOwnProps);
	});
});
