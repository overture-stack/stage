import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import useAuthContext, { AuthProvider } from './useAuthContext';
import { AUTH_PROVIDER } from '../utils/constants';
import { getConfig } from '../config';

jest.mock('next-auth/react', () => ({ signOut: jest.fn() }));
jest.mock('next/router', () => ({ useRouter: () => ({ pathname: '/' }) }));
const keycloakSettings = {
	NEXT_PUBLIC_KEYCLOAK_CLIENT_ID: 'webclient',
	NEXT_PUBLIC_KEYCLOAK_HOST: 'https://keycloak.example.org',
	NEXT_PUBLIC_KEYCLOAK_REALM: 'overture',
};
// constants.ts reads the config when it loads, so the mock answers before each test sets what it should hold.
jest.mock('../config', () => ({
	getConfig: jest.fn(() => ({ NEXT_PUBLIC_KEYCLOAK_HOST: '', NEXT_PUBLIC_KEYCLOAK_REALM: '' })),
}));
const mockGetConfig = getConfig as jest.Mock;

const Probe = () => {
	const { user } = useAuthContext();
	return <span>{user ? `signed in as ${user.id}` : 'nobody signed in'}</span>;
};

const renderFirstPaint = (session: unknown) =>
	renderToStaticMarkup(
		<AuthProvider session={session}>
			<Probe />
		</AuthProvider>,
	);

describe('AuthProvider on the first render', () => {
	beforeEach(() => {
		mockGetConfig.mockReturnValue(keycloakSettings);
	});

	const keycloakSession = {
		account: { provider: AUTH_PROVIDER.KEYCLOAK },
		expires: 'later',
		user: { email: 'ada@example.org', firstName: 'Ada', id: 'user-1', lastName: 'Lovelace' },
	};

	it('describes the signed-in person on the first render, so the header never shows Log in to someone signed in', () => {
		expect(renderFirstPaint(keycloakSession)).toContain('signed in as user-1');
	});

	it('describes nobody on the first render when there is no session', () => {
		expect(renderFirstPaint(null)).toContain('nobody signed in');
	});

	it('describes nobody on the first render when no Keycloak settings are present, whatever the session holds', () => {
		mockGetConfig.mockReturnValue({});

		expect(renderFirstPaint(keycloakSession)).toContain('nobody signed in');
	});
});
