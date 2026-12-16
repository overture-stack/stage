import { getRequestManagementSession } from './authOptions';
import { getManagementSignInState } from './managementAuthorization';
import { draftOwnerKey, getManagementPageProps } from './managementPage';
import { getConfig } from '../config';

jest.mock('./authOptions', () => ({ getRequestManagementSession: jest.fn() }));
jest.mock('./managementAuthorization', () => ({ getManagementSignInState: jest.fn() }));
// constants.ts reads the config when it loads, so the mock answers before each test sets what it should hold.
jest.mock('../config', () => ({
	getConfig: jest.fn(() => ({ NEXT_PUBLIC_KEYCLOAK_HOST: '', NEXT_PUBLIC_KEYCLOAK_REALM: '' })),
}));

const mockedGetConfig = getConfig as jest.MockedFunction<typeof getConfig>;
const configWith = (isManagementOn: boolean) =>
	({
		NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED: isManagementOn,
		SESSION_ENCRYPTION_SECRET: 'a-session-secret-of-at-least-thirty-two-characters',
	}) as ReturnType<typeof getConfig>;

const mockedSignInState = getManagementSignInState as jest.MockedFunction<typeof getManagementSignInState>;
const mockedManagementSession = getRequestManagementSession as jest.MockedFunction<typeof getRequestManagementSession>;

const context = { req: {}, res: {}, resolvedUrl: '/manage/STUDY-1' } as any;

beforeEach(() => {
	jest.clearAllMocks();
	mockedGetConfig.mockReturnValue(configWith(true));
	mockedManagementSession.mockReturnValue({ id: 'management-1', subject: 'user-1' });
});

describe('draftOwnerKey', () => {
	it('is the same for one person, and different between people', () => {
		expect(draftOwnerKey('user-1', 'secret')).toBe(draftOwnerKey('user-1', 'secret'));
		expect(draftOwnerKey('user-1', 'secret')).not.toBe(draftOwnerKey('user-2', 'secret'));
	});

	it('cannot be matched to a subject without the secret', () => {
		expect(draftOwnerKey('user-1', 'secret')).not.toBe(draftOwnerKey('user-1', 'another-secret'));
		expect(draftOwnerKey('user-1', 'secret')).not.toContain('user-1');
	});
});

describe('getManagementPageProps', () => {
	it("renders the management UI with the person's draft owner key once they hold a management sign-in", async () => {
		mockedSignInState.mockResolvedValue({ status: 'ready' });

		expect(await getManagementPageProps(context)).toEqual({
			props: { draftOwner: draftOwnerKey('user-1', configWith(true).SESSION_ENCRYPTION_SECRET), status: 'ready' },
		});
		expect(mockedSignInState).toHaveBeenCalledWith(context.req, context.res, '/manage/STUDY-1');
	});

	it('sends a person without a management sign-in to make one', async () => {
		mockedSignInState.mockResolvedValue({ signInUrl: '/api/auth/management/signin?returnTo=x', status: 'signInNeeded' });

		expect(await getManagementPageProps(context)).toEqual({
			redirect: { destination: '/api/auth/management/signin?returnTo=x', permanent: false },
		});
	});

	it('offers a sign-in rather than sending the person, after a recent failure', async () => {
		mockedSignInState.mockResolvedValue({ signInUrl: '/api/auth/management/signin?returnTo=x', status: 'failed' });

		expect(await getManagementPageProps(context)).toEqual({
			props: { signInUrl: '/api/auth/management/signin?returnTo=x', status: 'failed' },
		});
	});

	it('sends a person who is not signed in to sign in to Stage', async () => {
		mockedSignInState.mockResolvedValue({ status: 'signedOut' });
		mockedManagementSession.mockReturnValue(undefined);

		expect(await getManagementPageProps(context)).toEqual({ redirect: { destination: '/login', permanent: false } });
	});

	describe('with management off', () => {
		beforeEach(() => {
			mockedGetConfig.mockReturnValue(configWith(false));
		});

		it('answers not found, whatever the person holds', async () => {
			mockedSignInState.mockResolvedValue({ status: 'ready' });

			expect(await getManagementPageProps(context)).toEqual({ notFound: true });
		});

		it('answers not found before reading any session', async () => {
			await getManagementPageProps(context);

			expect(mockedSignInState).not.toHaveBeenCalled();
			expect(mockedManagementSession).not.toHaveBeenCalled();
		});
	});
});
