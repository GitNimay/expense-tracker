// Stands in for expo-local-authentication: the light is on long enough for a picture, then the phone is recognised.
export const SecurityLevel = { NONE: 0 };
export const getEnrolledLevelAsync = async () => 2;
export const authenticateAsync = () => new Promise<{ success: true }>((done) => setTimeout(() => done({ success: true }), 6000));
