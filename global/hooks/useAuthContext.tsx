/*
 *
 * Copyright (c) 2022 The Ontario Institute for Cancer Research. All rights reserved
 *
 *  This program and the accompanying materials are made available under the terms of
 *  the GNU Affero General Public License v3.0. You should have received a copy of the
 *  GNU Affero General Public License along with this program.
 *   If not, see <http://www.gnu.org/licenses/>.
 *
 *  THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY
 *  EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES
 *  OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT
 *  SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT,
 *  INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED
 *  TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS;
 *  OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER
 *  IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN
 *  ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 *
 */

import React, { createContext, Dispatch, SetStateAction, useEffect, useState } from 'react';
import { signOut } from 'next-auth/react';
import { useRouter } from 'next/router';

import { LOGIN_PATH } from '../utils/constants';
import { AccessProblem } from '../utils/explorerAccess';
import getInternalLink from '../utils/getInternalLink';
import { userFromSession } from '../utils/sessionState';
import { UserWithId } from '../../global/types';
import { getConfig } from '../config';

type T_AuthContext = {
	/**
	 * What a protected request on the current page learned about the person's access. Cleared when the person or the
	 * page changes, so each page re-learns it from its own requests and nothing observed earlier goes stale.
	 */
	accessProblem?: AccessProblem;
	/** Records what a protected request learned about the person's access, for every page to read. */
	reportAccessProblem: Dispatch<SetStateAction<AccessProblem | undefined>>;
	user?: UserWithId;
};

const AuthContext = createContext<T_AuthContext>({
	reportAccessProblem: () => undefined,
	user: undefined,
});

if (process.env.NODE_ENV === 'development') {
	AuthContext.displayName = 'AuthContext';
}

export const AuthProvider = ({
	children,
	session,
}: {
	children: React.ReactElement;
	session: any;
}) => {
	const { NEXT_PUBLIC_AUTH_PROVIDER } = getConfig();
	// Read the session on the first render, so the server's paint matches the browser's.
	const [user, setUser] = useState<UserWithId | undefined>(() => userFromSession(NEXT_PUBLIC_AUTH_PROVIDER, session));
	const [accessProblem, reportAccessProblem] = useState<AccessProblem>();

	useEffect(() => {
		setUser(userFromSession(NEXT_PUBLIC_AUTH_PROVIDER, session));
	}, [NEXT_PUBLIC_AUTH_PROVIDER, session]);

	// Access learned for one person never applies to the next, and access learned on one page is not assumed on
	// another, which may make no protected request at all.
	const personKey = user?.id ?? 'signed-out';
	const { pathname } = useRouter();
	useEffect(() => {
		reportAccessProblem(undefined);
	}, [pathname, personKey]);

	useEffect(() => {
		if (accessProblem === 'session-ended') {
			signOut({ callbackUrl: `${getInternalLink({ path: LOGIN_PATH })}?session_expired=true` });
		}
	}, [accessProblem]);

	const authData = {
		accessProblem,
		reportAccessProblem,
		user,
	};

	return <AuthContext.Provider value={authData}>{children}</AuthContext.Provider>;
};

export default function useAuthContext() {
	return React.useContext(AuthContext);
}
