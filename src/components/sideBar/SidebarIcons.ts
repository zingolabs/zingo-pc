/**
 * The sidebar's own icons (Zingo PC icon set V1.4): a base stroke in the item's colour and an
 * accent part, `zingoAccent`, that the active item paints green. Home and Messages follow
 * zingo-mobile's HomeTabIcon and MessagesIcon.
 */
import { createLucideIcon, type LucideIconNode } from "lucide-react";

/** Scales an icon about the centre of its 24×24 box, so all eight read at the same size. */
const fit = (scale: number, nodes: LucideIconNode[]): LucideIconNode[] =>
  nodes.map(([tag, attrs]) => [
    tag,
    { ...attrs, transform: `translate(12 12) scale(${scale}) translate(-12 -12) ${attrs.transform ?? ""}`.trim() },
  ]);

export const ZingoHome = createLucideIcon(
  "ZingoHome",
  fit(0.86, [
    [
      "path",
      {
        d: "M37.4867 60.8388L79.2751 24.5812C82.9623 21.3037 86.4447 21.3037 89.7222 24.5812L131.511 60.8388V113.074C131.511 119.22 128.438 122.292 122.293 122.292H47.3193C40.7642 122.292 37.4867 119.22 37.4867 113.074V60.8388Z",
        transform: "scale(.218181818) translate(-29.5 -17)",
        stroke: "currentColor",
        strokeWidth: "8",
        key: "0",
        className: "zingoBase",
      },
    ],
    [
      "path",
      {
        d: "M82.9109 107.169C62.7476 107.169 49.9165 94.1218 49 76C70.0797 77.4497 82.9109 89.0477 86.5769 106.445L82.9109 107.169Z",
        transform: "scale(.218181818) translate(-29.5 -17)",
        fill: "currentColor",
        key: "1",
        className: "zingoAccent",
      },
    ],
    [
      "path",
      {
        d: "M68.4999 92.0174C68.1391 91.8791 67.7331 92.0601 67.5933 92.4216C67.4534 92.783 67.6326 93.1881 67.9935 93.3264L68.2467 92.6719L68.4999 92.0174ZM80.8284 103.137C81.055 103.45 81.4931 103.519 81.8068 103.291C82.1206 103.063 82.1912 102.625 81.9646 102.312L81.3965 102.725L80.8284 103.137ZM68.2467 92.6719L67.9935 93.3264C74.2083 95.7071 77.9938 99.2258 80.8284 103.137L81.3965 102.725L81.9646 102.312C78.9965 98.216 75.0044 94.5091 68.4999 92.0174L68.2467 92.6719Z",
        transform: "scale(.218181818) translate(-29.5 -17)",
        fill: "#05234c",
        key: "2",
        className: "zingoAccent",
      },
    ],
    [
      "path",
      {
        d: "M83.5769 102.024C85.8718 78.6098 98.1111 64.561 118 63C118 84.0732 103.466 100.463 83.5769 102.024Z",
        transform: "scale(.218181818) translate(-29.5 -17)",
        fill: "currentColor",
        key: "3",
        className: "zingoAccent",
      },
    ],
    [
      "path",
      {
        d: "M83.5769 103.554C88.7899 94.2698 94.003 87.8423 101.171 82.1289",
        transform: "scale(.218181818) translate(-29.5 -17)",
        stroke: "#05234c",
        strokeWidth: "1.40154",
        key: "4",
        className: "zingoAccent",
      },
    ],
    [
      "path",
      {
        d: "M84 102V113.547",
        transform: "scale(.218181818) translate(-29.5 -17)",
        stroke: "currentColor",
        strokeWidth: "5.139",
        key: "5",
        className: "zingoAccent",
      },
    ],
  ]),
);
export const ZingoSend = createLucideIcon(
  "ZingoSend",
  fit(0.91, [
    [
      "path",
      {
        d: "M2 9.2 22 2 15 21 10.5 13 2 9.2Z M10.5 13 21.6 2.4",
        stroke: "currentColor",
        key: "0",
        className: "zingoBase",
      },
    ],
    [
      "path",
      {
        d: "M2 16.5 5 13.5 M3.5 21 8 16.5 M9 21 10.5 19.5",
        stroke: "currentColor",
        key: "1",
        className: "zingoAccent",
      },
    ],
  ]),
);
export const ZingoReceive = createLucideIcon(
  "ZingoReceive",
  fit(0.89, [
    [
      "path",
      {
        d: "M2 6V3.6Q2 2 3.6 2H6 M18 2H20.4Q22 2 22 3.6V6 M22 18V20.4Q22 22 20.4 22H18 M6 22H3.6Q2 22 2 20.4V18 M6 6h4v4H6z M14 6h4v4h-4z M6 14h4v4H6z",
        stroke: "currentColor",
        key: "0",
        className: "zingoBase",
      },
    ],
    [
      "path",
      { d: "M14 18Q13.5 14 18.5 13.5Q18.5 18.5 14 18Z", stroke: "currentColor", key: "1", className: "zingoAccent" },
    ],
  ]),
);
export const ZingoSwap = createLucideIcon(
  "ZingoSwap",
  fit(0.91, [
    [
      "path",
      {
        d: "M3 10Q2 3 10 3Q11 10 3 10Z M14 4Q19 5 20.5 10L17 8.5 M20.5 10 22 6.5 M10 20Q5 19 3.5 14L7 15.5 M3.5 14 2 17.5",
        stroke: "currentColor",
        key: "0",
        className: "zingoBase",
      },
    ],
    ["path", { d: "M21 14Q22 21 14 21Q13 14 21 14Z", stroke: "currentColor", key: "1", className: "zingoAccent" }],
  ]),
);
export const ZingoHistory = createLucideIcon(
  "ZingoHistory",
  fit(1.03, [
    ["path", { d: "M3 10a9 9 0 1 1 .8 6 M3 4.5V10h5.5", stroke: "currentColor", key: "0", className: "zingoBase" }],
    ["path", { d: "M12 7v5l3.5 2", stroke: "currentColor", key: "1", className: "zingoAccent" }],
  ]),
);
export const ZingoMessages = createLucideIcon(
  "ZingoMessages",
  fit(1.06, [
    [
      "path",
      {
        d: "M23.8373 6.16265C21.7863 4.09828 19.0793 2.81417 16.1831 2.5317C13.2868 2.24924 10.3827 2.98612 7.97151 4.61531C5.56031 6.24451 3.79308 8.66391 2.97449 11.4564C2.1559 14.2489 2.33725 17.2395 3.48728 19.9127C3.60714 20.1611 3.64647 20.4408 3.59978 20.7127L2.49978 26.0001C2.4574 26.2029 2.46606 26.4129 2.52497 26.6115C2.58388 26.81 2.6912 26.9908 2.83728 27.1376C2.95704 27.2565 3.09962 27.3499 3.25645 27.4122C3.41327 27.4745 3.58109 27.5044 3.74978 27.5002H3.99978L9.34978 26.4251C9.62169 26.3925 9.89743 26.4312 10.1498 26.5377C12.8229 27.6877 15.8135 27.869 18.606 27.0504C21.3985 26.2319 23.8179 24.4646 25.4471 22.0534C27.0763 19.6422 27.8132 16.7381 27.5307 13.8419C27.2483 10.9456 25.9642 8.23863 23.8998 6.18765L23.8373 6.16265ZM24.8748 16.6127C24.6304 18.1051 24.0507 19.5227 23.1792 20.7588C22.3078 21.9948 21.1673 23.0171 19.8437 23.7487C18.5201 24.4803 17.0478 24.9022 15.5376 24.9825C14.0273 25.0629 12.5186 24.7997 11.1248 24.2127C10.6301 24.0036 10.0993 23.8932 9.56228 23.8877C9.32762 23.8891 9.09349 23.91 8.86228 23.9501L5.33728 24.6627L6.04978 21.1376C6.19091 20.3742 6.09946 19.586 5.78728 18.8752C5.20027 17.4814 4.93704 15.9726 5.0174 14.4624C5.09775 12.9522 5.51961 11.4798 6.25121 10.1562C6.98281 8.83259 8.0051 7.69215 9.24115 6.82071C10.4772 5.94928 11.8948 5.36955 13.3873 5.12515C14.9539 4.86804 16.5592 4.98762 18.0704 5.47398C19.5816 5.96033 20.9553 6.7995 22.0779 7.92207C23.2004 9.04464 24.0396 10.4183 24.526 11.9296C25.0123 13.4408 25.1319 15.0461 24.8748 16.6127Z",
        fill: "currentColor",
        stroke: "none",
        transform: "scale(0.8)",
        fillRule: "evenodd",
        key: "0",
        className: "zingoBase",
      },
    ],
    [
      "path",
      {
        d: "M15 16.25C15.6904 16.25 16.25 15.6904 16.25 15C16.25 14.3096 15.6904 13.75 15 13.75C14.3096 13.75 13.75 14.3096 13.75 15C13.75 15.6904 14.3096 16.25 15 16.25ZM20 16.25C20.6904 16.25 21.25 15.6904 21.25 15C21.25 14.3096 20.6904 13.75 20 13.75C19.3096 13.75 18.75 14.3096 18.75 15C18.75 15.6904 19.3096 16.25 20 16.25ZM10 16.25C10.6904 16.25 11.25 15.6904 11.25 15C11.25 14.3096 10.6904 13.75 10 13.75C9.30964 13.75 8.75 14.3096 8.75 15C8.75 15.6904 9.30964 16.25 10 16.25Z",
        fill: "currentColor",
        stroke: "none",
        transform: "scale(0.8)",
        fillRule: "evenodd",
        key: "1",
        className: "zingoAccent",
      },
    ],
  ]),
);
export const ZingoContacts = createLucideIcon("ZingoContacts", [
  [
    "path",
    {
      d: "M6.5 2.5h12a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2h-12a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2Z M2.5 8H6 M2.5 16H6",
      stroke: "currentColor",
      transform: "translate(0.5 0)",
      key: "0",
      className: "zingoBase",
    },
  ],
  [
    "path",
    {
      d: "M15 9.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0 M8.5 17c.7-4 7.3-4 8 0",
      stroke: "currentColor",
      transform: "translate(0.5 0)",
      key: "1",
      className: "zingoAccent",
    },
  ],
]);
export const ZingoSettings = createLucideIcon(
  "ZingoSettings",
  fit(1.04, [
    [
      "path",
      {
        d: "M3 7h3 M12 7h9 M3 17h9 M18 17h3 M18 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
        stroke: "currentColor",
        key: "0",
        className: "zingoBase",
      },
    ],
    ["path", { d: "M12 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0", stroke: "currentColor", key: "1", className: "zingoAccent" }],
  ]),
);
