import LoginPage from '../pages/login';
import UserPage from '../pages/user';

const keycloakSettings = {
	NEXT_PUBLIC_KEYCLOAK_CLIENT_ID: 'webclient',
	NEXT_PUBLIC_KEYCLOAK_HOST: 'https://keycloak.example.org',
	NEXT_PUBLIC_KEYCLOAK_REALM: 'overture',
};
let mockConfig: Record<string, string> = {};
jest.mock('../global/config', () => ({
	getConfig: () => mockConfig,
}));
jest.mock('../components/pages/404', () => ({ __esModule: true, default: () => null }));
jest.mock('../components/pages/login', () => ({ __esModule: true, default: () => null }));
jest.mock('../components/pages/user', () => ({ __esModule: true, default: () => null }));

const routes = [
	{ isPublic: false, name: '/user', page: UserPage },
	{ isPublic: true, name: '/login', page: LoginPage },
];

describe.each(routes)('the $name route', ({ isPublic, page }) => {
	it('answers a direct request with status 404 when sign-in is off', async () => {
		mockConfig = {};
		const res = { statusCode: 200 };

		await page.getInitialProps({ res } as any);

		expect(res.statusCode).toBe(404);
	});

	it('answers a direct request normally when the Keycloak settings are present', async () => {
		mockConfig = keycloakSettings;
		const res = { statusCode: 200 };

		await page.getInitialProps({ res } as any);

		expect(res.statusCode).toBe(200);
	});

	it(`${isPublic ? 'stays public' : 'still requires a session'} when the Keycloak settings are present`, () => {
		expect(page.isPublic).toBe(isPublic);
	});
});
