export type LoginResponse = {
  accessToken: string;
};

/** The password is right, and a code is still expected. */
export type SecondFactorResponse = {
  secondFactorToken: string;
};
