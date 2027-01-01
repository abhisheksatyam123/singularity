// Pose language and the tables that several characters share.
//
// A point is [forward, right, up] in pixels from the ground below the pelvis.
// lean: shoulders ahead of the feet. hip: pelvis ahead of the feet. drop: crouch.
// twist: degrees, right shoulder forward. rh/lh: right and left hand.
// aim: direction of the tool. lh 'haft' puts the left hand on the haft.
// feet: right foot, left foot as [forward, right].
// views: SW overrides. straight: these hands are not turned with the swing.

// Usual feet: standing in a blow, in a wide blow, squatting.
export const STANCE = [[4, 6], [-4, -6]];
export const WIDE = [[5, 7.5], [-6, -7.5]];
export const SQUAT = [[3, 6.5], [-3, -6.5]];

// A blow straight at or away from the viewer would hide itself, so every view
// turns the swing. struck: degrees to his right for the ready, strike, impact and
// recovery frames. cocked: the same for the two frames with the tool drawn back.
// out: pixels the raised hands move to his right, clear of the head.
// carry: where a tool that is only held is moved, clear of the body.
export const SWING = {
  SW: { struck: 0, cocked: 25, out: 0, carry: [0, 0, 0] },
};
// Offset for picking hands in SW: [forward, outward, up].
export const PICKING_REACH = { SW: [0, 0, 0] };
// A dying man lets the weapon sink outwards: degrees to his right.
export const SINKING = { SW: 0 };

// How far SW turns the work of a builder to his right.
export const BUILD_TURN = { SW: 16 };

// Seen from the left front, a tool is drawn back over the shoulder nearer to the viewer.
export const OVER_SHOULDER = { straight: true, twist: 30, rh: [-6, -8, 24], aim: [-0.55, -0.35, 0.75] };
export const OVER_SHOULDER_VIEWS = { SW: OVER_SHOULDER };

// Death, frames 0-2: he is still upright. fallen.js draws the rest.
export const DYING = [
  { drop: 1, lean: -4, hip: -2, twist: 20, head: -2, feet: STANCE, rh: [3, 11, 20], aim: [0.75, 0.35, 0.1], lh: [5, -1, 23] },
  { drop: 6, lean: -1, hip: -2, twist: 5, head: 1, feet: SQUAT, rh: [6, 11, 13], aim: [0.8, 0.35, -0.35], lh: [5, -1, 18] },
  { drop: 9.6, lean: 1, hip: 0, head: 2, feet: [[-6, 5], [-7, -5]], kneel: true, rh: [2, 9, 7], lh: [5, -2, 15], dropped: true },
];

// Once dropped, the weapon lies still on the ground on his right, in every frame.
export const DROPPED = { grip: [-16, 39], angle: -88 };
