// The beats of the hero's jumps, shared by the rules that move him and the model that draws him.

/** The kick, in seconds: a hop, another hop, a crouch, then both boots. `off` leaves the ground, `on` meets it, or the man. */
export const KICK = { off: [0.1, 0.5, 0.95], on: [0.4, 0.8, 1.3], land: 1.45, end: 1.65 } as const;

/** Getting off the horse or back on it, as fractions of the jump. */
export const LEAP_SPRING = 0.12;
export const LEAP_LAND = 0.84;
