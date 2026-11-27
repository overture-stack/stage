import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import useAuthContext, { AuthProvider } from './useAuthContext';
import { AUTH_PROVIDER } from '../utils/constants';

jest.mock('next-auth/react', () => ({ signOut: jest.fn() }));
jest.mock('next/router', () => ({ useRouter: () => ({ pathname: '/' }) }));
jest.mock('../config', () => ({
	getConfig: () => ({
		NEXT_PUBLIC_AUTH_PROVIDER: 'keycloak',
		NEXT_PUBLIC_KEYCLOAK_HOST: 'https://keycloak.example.org',
		NEXT_PUBLIC_KEYCLOAK_REALM: 'overture',
	}),
}));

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
});
