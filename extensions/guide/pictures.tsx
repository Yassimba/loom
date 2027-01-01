import styles from "./guide.module.css";
import type { News } from "./src/features.ts";

const PICTURES: Record<News["picture"], () => React.ReactNode> = {
  reply: () => (
    <>
      <span className={styles.quoted}>The sign-up button moves up.</span>
      <span className={styles.note}>
        <b>@Anna</b> is this what you meant?
      </span>
    </>
  ),
  drawing: () => (
    <span className={styles.drawing}>
      <span>shop</span>
      <i />
      <span data-new="">+ payments</span>
    </span>
  ),
  strip: () => (
    <span className={styles.chat}>
      <span>
        <i />
        <i />
        <i />
      </span>
      <span>
        <i />
        <i data-strong="" />
        <i />
        <i />
      </span>
    </span>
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
