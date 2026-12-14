import LoginPage from '../pages/login';
import UserPage from '../pages/user';

let mockAuthProvider = '';
jest.mock('../global/config', () => ({
	getConfig: () => ({ NEXT_PUBLIC_AUTH_PROVIDER: mockAuthProvider }),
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
		mockAuthProvider = '';
		const res = { statusCode: 200 };

		await page.getInitialProps({ res } as any);

		expect(res.statusCode).toBe(404);
	});

	it('answers a direct request normally when the auth provider is keycloak', async () => {
		mockAuthProvider = 'keycloak';
		const res = { statusCode: 200 };

		await page.getInitialProps({ res } as any);

		expect(res.statusCode).toBe(200);
	});

	it(`${isPublic ? 'stays public' : 'still requires a session'} when the auth provider is keycloak`, () => {
		expect(page.isPublic).toBe(isPublic);
	});
});
