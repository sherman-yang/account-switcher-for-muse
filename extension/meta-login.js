// The Meta login in Chrome, which muse.ai uses for its sign-in.
//
// In every sign-in that was watched, the muse.ai login of the sign-in before ended,
// unless the cookies of meta.com were gone first. How Meta does that is not documented.

// Optional. The popup asks for it before the first sign-in that could end another login.
export const META_ACCESS = { origins: ['*://*.meta.com/*'] };

export const META_HOST = 'meta.com';
