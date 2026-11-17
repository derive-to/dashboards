/**
 * A ref object that holds an element: what `useRef<T>(null)` gives and what an element's `ref`
 * takes, in React 18's types and React 19's alike. The two name the same object differently
 * (`RefObject<T>` and `RefObject<T | null>`), so a prop typed with either does not compile on
 * the other; a component that is handed a ref types it with this.
 */
export type Held<T> = { readonly current: T | null };
