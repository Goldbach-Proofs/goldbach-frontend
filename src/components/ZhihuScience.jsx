import { useId } from 'react'
import { tr } from '../js/config.mjs'

// Redrawn from the co-initiator's official mark so it can take the colours of
// each theme. The lettering is cut out of the speech bubble: whatever is
// behind the logo shows through, on light and dark backgrounds alike.
const letters =
  'M73.3 27.1C69 27 66.3 28.6 64.5 31.6 62.8 34.4 62.3 37.6 61.2 40.4L55.3 54.3C60.2 54.3 64 52.6 66.1 48.8L68.4 44.3H74V62.8H63.4C59 62.8 56 66 56 70.4H73.4C72.7 76.8 70.7 81.8 67.6 87 64.5 92.3 60.2 97.4 54.4 102.9 61.6 104.8 66.3 102.7 69.9 98.8 73.5 94.8 76.6 88.6 78.8 82.9L91.9 101.9C93.8 98 94.6 93.7 92.5 89.6 90.6 86 87.5 82.3 84.8 78.2L79.4 81.6C80.3 78.4 80.9 74.6 81.1 70.4H97.1V67.5C97.1 64.4 95.3 62.8 92.2 62.8H81.4V44.3H95.7V41.7C95.7 38.6 94 36.8 90.7 36.8H70.2ZM99.4 36.8V95H107.5L108.6 102 119.8 95H132.6V36.8ZM106.6 44.3H125V87.8H118.3L112.3 91.5 111.6 87.8H106.6ZM153.5 35.3C155.2 39.6 157.5 41.8 161.8 41.7L184.9 40.9V65.7H151C151.3 70.4 154.2 73.1 158.8 73.1H184.9V90.6C184.9 94.2 183.6 95.4 180.4 95.4H171.2C173.3 100.7 177.2 103.8 182.6 103.8 189 103.8 192.6 100 192.6 93.4V73.1H221.8C225 73.1 226.7 71.6 226.6 68.7L226.5 65.7H192.6V40.4L217 39.4C220.9 39.2 222.8 34.6 222.6 29.2 210 31.6 196 32.7 181.6 33.5 171.6 34.1 162 34.9 153.5 35.3ZM159.5 48.2C162.6 45.2 166.1 44.9 168.6 48.1L176.8 59.4 171.1 63.8ZM217.7 48.1C214.6 45.2 211 44.9 208.5 48.1L200.2 59.4 206 63.8Z'
const bubble =
  'M248.8 26.8H390.2A7 7 0 0 1 397.2 33.8V98.3A7 7 0 0 1 390.2 105.3H314.4L291.5 120.4 288.8 105.3H248.8A7 7 0 0 1 241.8 98.3V33.8A7 7 0 0 1 248.8 26.8Z'
const cut =
  'M262.6 42.3Q272 42 280.2 40.8M261.4 56H280.3M271 42.5V92.4M271 57.5Q266.4 68.6 260.9 79.1M273.2 65.2 280.2 70.1M290.4 45 297.5 51M287.3 59.8 294.4 65.8M283.8 77.1 315.5 74.5M306 38.2V92.7M334.4 38.8 340.4 46M350.7 37.6 356.7 47M373.9 38.6 366.3 47.4M329.7 60.3V54A3 3 0 0 1 332.7 51H376.1A3 3 0 0 1 379.1 54V60.3M337.7 61.9H367.8C369.5 61.9 369.7 63.3 368.2 64.2L357.6 70.7C356.1 71.7 355.7 72.8 355.7 75V86.4C355.7 90 353.9 91.9 350.2 91.9H342.2M326.4 76H382.5'

export function ZhihuScience({ className }) {
  const id = useId()
  return (
    <svg className={className} viewBox="54 26 344 95" role="img" aria-label={tr('知乎科学', 'Zhihu Science')}>
      <mask id={id} maskUnits="userSpaceOnUse" x="240" y="25" width="160" height="98">
        <path fill="#fff" d={bubble} />
        <path
          fill="none"
          stroke="#000"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
          d={cut}
        />
      </mask>
      <path fill="currentColor" fillRule="evenodd" d={letters} />
      <path fill="currentColor" mask={`url(#${id})`} d={bubble} />
    </svg>
  )
}
