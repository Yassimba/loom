import { ImageIcon } from "@earendil-works/pi-roam/v1/web";
import styles from "./guide.module.css";
import type { News } from "./src/features.ts";

const PICTURES: Record<News["picture"], () => React.ReactNode> = {
  cite: () => (
    <>
      <span>
        Move the <mark>sign-up button</mark> up.
      </span>
      <span className={styles.note}>Make this blue instead</span>
    </>
  ),
  images: () => (
    <span className={styles.images}>
      <ImageIcon />
      <ImageIcon />
      <ImageIcon />
    </span>
  ),
  computer: () => (
    <>
      <meter max={100} value={35} />
      <meter max={100} value={62} />
      <meter max={100} value={48} />
    </>
  ),
};

export function NewsPicture({ of }: { readonly of: News["picture"] }) {
  const Picture = PICTURES[of];
  return (
    <div aria-hidden="true" className={styles.picture}>
      <Picture />
    </div>
  );
}
