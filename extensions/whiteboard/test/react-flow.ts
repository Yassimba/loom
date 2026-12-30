const D3 = ["color", "dispatch", "drag", "ease", "interpolate", "selection", "timer", "transition", "zoom"].map((name) => `d3-${name}`);
/** React Flow and what it needs, for a test that builds a copy of Whiteboard. */
export const REACT_FLOW = ["@xyflow", "classcat", "react-compiler-runtime", "zustand", ...D3];
