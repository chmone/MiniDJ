// hls.js's light build has no types of its own; it is the same Hls.
declare module 'hls.js/light' {
  import Hls from 'hls.js';
  export default Hls;
}
