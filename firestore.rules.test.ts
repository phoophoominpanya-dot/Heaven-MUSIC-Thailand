/**
 * Security Rules Specification Assertions for Heaven Music
 * Documents required positive and negative access-control behaviors.
 */
export const SECURITY_RULE_CASES = [
  {
    name: 'Denies unauthenticated access to user profiles',
    path: '/users/user_a',
    authUid: null,
    operation: 'get',
    expected: 'DENY',
  },
  {
    name: 'Denies cross-user playlist reads',
    path: '/users/user_a/playlists/pl-1',
    authUid: 'user_b',
    operation: 'get',
    expected: 'DENY',
  },
  {
    name: 'Denies uid spoofing on profile creation',
    path: '/users/user_a',
    authUid: 'user_a',
    payload: { uid: 'user_b', displayName: 'Fake' },
    operation: 'create',
    expected: 'DENY',
  },
  {
    name: 'Allows owner to create valid pinned playlist with serverTimestamp',
    path: '/users/user_a/playlists/pl-123',
    authUid: 'user_a',
    payload: {
      id: 'pl-123',
      name: 'Chill Mix',
      isPinned: true,
      trackCount: 3,
      tracksJson: '[]',
      createdAt: 1700000000000,
      updatedAt: 'SERVER_TIME',
    },
    operation: 'create',
    expected: 'ALLOW',
  },
  {
    name: 'Denies playlist writes exceeding 150KB tracksJson limit',
    path: '/users/user_a/playlists/pl-big',
    authUid: 'user_a',
    operation: 'create',
    expected: 'DENY',
  },
  {
    name: 'Allows owner to register current connected device',
    path: '/users/user_a/devices/dev-abc',
    authUid: 'user_a',
    operation: 'create',
    expected: 'ALLOW',
  },
] as const;
