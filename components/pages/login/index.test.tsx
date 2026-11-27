/** @jest-environment jsdom */

import { render, unmountComponentAtNode } from 'react-dom';
import { act } from 'react-dom/test-utils';
import { ThemeProvider } from '@emotion/react';
import { signIn } from 'next-auth/react';

import defaultTheme from '../../theme';
import { LoginButton } from './index';
import { AUTH_PROVIDER, EXPLORER_PATH } from '@/global/utils/constants';

jest.mock('next-auth/react', () => ({ signIn: jest.fn() }));
jest.mock('../../PageLayout', () => ({
	__esModule: true,
	default: ({ children }: { children: React.ReactNode }) => children,
}));

const mockSignIn = signIn as jest.Mock;
const Icon = () => null;

describe('LoginButton', () => {
	let container: HTMLDivElement;

	const renderLoginButton = (path: string) => {
		act(() => {
			render(
				<ThemeProvider theme={defaultTheme}>
					<LoginButton Icon={Icon} title="Log in with Keycloak" path={path} />
				</ThemeProvider>,
				container,
			);
		});
	};

	const getButton = () => {
		const button = container.querySelector('button');
		if (!button) {
			throw new Error('no button was rendered');
		}
		return button;
	};

	const click = (element: HTMLElement) => {
		act(() => {
			element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		});
	};

	beforeEach(() => {
		container = document.createElement('div');
		document.body.appendChild(container);
	});

	afterEach(() => {
		unmountComponentAtNode(container);
		container.remove();
		jest.clearAllMocks();
	});

	describe('when a login path is configured', () => {
		it('renders a button, not a link, so assistive technology announces it as one', () => {
			renderLoginButton('keycloak');

			const button = getButton();
			expect(button.tagName).toBe('BUTTON');
			expect(button.getAttribute('type')).toBe('button');
			expect(container.querySelector('a[href="#"]')).toBeNull();
		});

		it('calls signIn for Keycloak when clicked', () => {
			renderLoginButton('keycloak');

			click(getButton());

			expect(mockSignIn).toHaveBeenCalledTimes(1);
			expect(mockSignIn).toHaveBeenCalledWith(AUTH_PROVIDER.KEYCLOAK, { callbackUrl: EXPLORER_PATH });
		});
	});

	describe('when no login path is configured', () => {
		it('does not call signIn when clicked', () => {
			renderLoginButton('');

			const button = getButton();
			expect(button.disabled).toBe(true);

			click(button);

			expect(mockSignIn).not.toHaveBeenCalled();
		});
	});
});
