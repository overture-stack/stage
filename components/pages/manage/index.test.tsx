/** @jest-environment jsdom */
import { ManagementUiProvider, ResourceGrantsScreen } from '@overture-stack/usher-management-ui';
import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';

import { createManagementHost } from '@/global/utils/managementHost';

import { MANAGEMENT_ROLES } from '.';

jest.mock('next-auth/react', () => ({ signOut: jest.fn() }));

(global as any).IS_REACT_ACT_ENVIRONMENT = true;

const STEP_UP_CHALLENGE = 'Bearer error="insufficient_user_authentication", acr_values="confirmation", max_age=300';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) => ({
	headers: new Headers(headers),
	status,
	text: async () => JSON.stringify(body),
});

// Usher's Controller as the proxy relays it: a resource with no grants, and a step-up refusal for any new grant.
const controller = jest.fn(async (url: string, init?: RequestInit) => {
	const method = init?.method ?? 'GET';
	if (method === 'POST') {
		return json(401, { code: 'stepUpRequired' }, { 'WWW-Authenticate': STEP_UP_CHALLENGE });
	}
	if (url.endsWith('/admin/resources/STUDY-1')) {
		return json(200, { categories: [], displayName: 'Study One', externalId: 'STUDY-1' });
	}
	if (url.endsWith('/admin/categories')) {
		return json(200, { categories: [] });
	}
	return json(200, { grants: [] });
});

const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

const typeInto = (element: HTMLInputElement | HTMLSelectElement, value: string, event: 'change' | 'input') => {
	const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
	Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
	element.dispatchEvent(new Event(event, { bubbles: true }));
};

const buttonNamed = (name: string): HTMLButtonElement | undefined =>
	[...document.querySelectorAll('button')].find((button) => button.textContent === name);

const renderGrantsScreen = async (container: HTMLElement, navigate: (url: string) => void): Promise<Root> => {
	const root = createRoot(container);
	await act(async () => {
		root.render(
			<ManagementUiProvider host={createManagementHost({ draftOwner: 'owner-key', navigate })} roles={MANAGEMENT_ROLES}>
				<ResourceGrantsScreen externalId="STUDY-1" resourcesHref="/manage" />
			</ManagementUiProvider>,
		);
	});
	await flush();
	return root;
};

beforeEach(() => {
	controller.mockClear();
	(global as any).fetch = controller;
	window.sessionStorage.clear();
	window.history.replaceState({}, '', '/manage/STUDY-1');
});

describe('a step-up while giving access, in Stage', () => {
	it('signs in again at the level asked for, then restores the form on return without sending it again', async () => {
		const container = document.body.appendChild(document.createElement('div'));
		const navigate = jest.fn();
		const firstVisit = await renderGrantsScreen(container, navigate);

		await act(async () => {
			typeInto(container.querySelector('input[type="email"]') as HTMLInputElement, 'ada@example.org', 'input');
			typeInto(container.querySelectorAll('select')[0] as HTMLSelectElement, 'owner', 'change');
		});
		await act(async () => {
			buttonNamed('Give access')?.click();
		});
		await flush();
		await act(async () => {
			buttonNamed('Continue')?.click();
		});
		await flush();

		expect(navigate).toHaveBeenCalledWith(
			'/api/auth/management/signin?acr_values=confirmation&max_age=300&returnTo=%2Fmanage%2FSTUDY-1',
		);

		// The browser leaves for Keycloak and comes back to the same page.
		act(() => firstVisit.unmount());
		const returned = await renderGrantsScreen(container, navigate);

		expect(container.textContent).toContain('Your earlier entry has been restored. Review it and send it again.');
		expect((container.querySelector('input[type="email"]') as HTMLInputElement).value).toBe('ada@example.org');
		expect((container.querySelectorAll('select')[0] as HTMLSelectElement).value).toBe('owner');
		expect(controller.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);

		act(() => returned.unmount());
		container.remove();
	});
});
