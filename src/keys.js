// Key names used in on-screen prompts; pitch keys follow the "invert pitch" option.
export const K = { up: 'W', down: 'S', yawL: 'J', yawR: 'L', rear: 'B' }; // rear: hold for the rear-view camera
export function setInvertNames(invert) {
  // invert = true (default): W = nose up, S = nose down
  K.up = invert ? 'W' : 'S';
  K.down = invert ? 'S' : 'W';
}
