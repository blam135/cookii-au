import type { Ref } from 'react';
import styles from './review-jar.module.css';

const placements = {
  side: {
    backLeft: {
      left: '7%',
      top: '-14%',
      width: '53%',
      transform: 'rotate(-18deg) scaleY(.58)',
    },
    backRight: {
      left: '45%',
      top: '-17%',
      width: '54%',
      transform: 'rotate(16deg) scaleY(.64)',
    },
    left: {
      left: '-11%',
      top: '10%',
      width: '59%',
      transform: 'rotate(-49deg) scaleY(.69)',
    },
    right: {
      left: '51%',
      top: '8%',
      width: '58%',
      transform: 'rotate(42deg) scaleY(.67)',
    },
    lowerLeft: {
      left: '-4%',
      top: '43%',
      width: '55%',
      transform: 'rotate(153deg) scaleY(.6)',
    },
    lowerRight: {
      left: '48%',
      top: '46%',
      width: '54%',
      transform: 'rotate(-153deg) scaleY(.53)',
    },
    front: {
      left: '18%',
      top: '23%',
      width: '61%',
      transform: 'rotate(-12deg) scaleY(.84)',
    },
  },
  top: {
    back: {
      left: '17%',
      top: '-14%',
      width: '65%',
      transform: 'rotate(127deg) scaleY(.87)',
    },
    left: {
      left: '-20%',
      top: '20%',
      width: '63%',
      transform: 'rotate(-64deg) scaleY(.84)',
    },
    right: {
      left: '58%',
      top: '11%',
      width: '60%',
      transform: 'rotate(58deg) scaleY(.89)',
    },
    lowerRight: {
      left: '43%',
      top: '54%',
      width: '64%',
      transform: 'rotate(-142deg) scaleY(.82)',
    },
    front: {
      left: '12%',
      top: '33%',
      width: '65%',
      transform: 'rotate(-16deg) scaleY(.97)',
    },
  },
};

type JarGlassProps = {
  view: keyof typeof placements;
  className: string;
  filled?: boolean;
  ref?: Ref<HTMLSpanElement>;
};

export default function JarGlass({
  view,
  className,
  filled,
  ref,
}: JarGlassProps) {
  return (
    <span
      ref={ref}
      className={`${styles.glass} ${className}`}
      data-view={view}
      aria-hidden="true"
    >
      {filled && (
        <span className={styles.pile}>
          {Object.entries(placements[view]).map(([position, style]) => (
            <span key={position} style={style} />
          ))}
        </span>
      )}
    </span>
  );
}
