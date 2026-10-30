import { useSession } from 'next-auth/react';

import { INTERNAL_API_PROXY, SESSION_ENDED } from '@/global/utils/constants';

/**
 * The proxy route for Arranger calls: the protected route while someone is signed in, so their access token
 * reaches Arranger, and the public route when nobody is. Undefined while the session is loading or has ended,
 * so callers fetch nothing until it is known whose request this is.
 */
const useArrangerProxyPath = (): string | undefined => {
	const { data: session, status } = useSession();
	if (status === 'loading' || session?.error === SESSION_ENDED) {
		return undefined;
	}
	return status === 'authenticated' ? INTERNAL_API_PROXY.PROTECTED_ARRANGER : INTERNAL_API_PROXY.ARRANGER;
};

export default useArrangerProxyPath;
