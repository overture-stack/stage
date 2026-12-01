import { getRequestManagementSession } from './authOptions';
import { getManagementSignInState } from './managementAuthorization';
import { draftOwnerKey, getManagementPageProps } from './managementPage';

jest.mock('./authOptions', () => ({ getRequestManagementSession: jest.fn() }));
jest.mock('./managementAuthorization', () => ({ getManagementSignInState: jest.fn() }));

const mockedSignInState = getManagementSignInState as jest.MockedFunction<typeof getManagementSignInState>;
const mockedManagementSession = getRequestManagementSession as jest.MockedFunction<typeof getRequestManagementSession>;

const context = { req: {}, res: {}, resolvedUrl: '/manage/STUDY-1' } as any;

beforeEach(() => {
	jest.clearAllMocks();
	process.env.SESSION_ENCRYPTION_SECRET = 'a-session-secret-of-at-least-thirty-two-characters';
	mockedManagementSession.mockReturnValue({ id: 'management-1', subject: 'user-1' });
});

afterAll(() => {
	delete process.env.SESSION_ENCRYPTION_SECRET;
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
			props: { draftOwner: draftOwnerKey('user-1', process.env.SESSION_ENCRYPTION_SECRET ?? ''), status: 'ready' },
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
});
