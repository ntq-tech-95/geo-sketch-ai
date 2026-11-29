export type PracticeRuleKind =
  | 'has_segment'
  | 'has_triangle'
  | 'has_quad'
  | 'has_circle'
  | 'has_midpoint'
  | 'has_perpendicular'
  | 'has_parallel'
  | 'has_bisector'
  | 'has_tangent'
  | 'has_intersection'
  | 'has_angle';

export interface PracticeRule {
  kind: PracticeRuleKind;
  label: string;
}

export interface SampleProblem {
  id: string;
  title: string;
  grade: 6 | 7 | 8 | 9 | 10 | 11 | 12;
  dimension: '2d' | '3d';
  level: string;
  text: string;
  checks?: PracticeRule[];
}

export const SAMPLE_PROBLEMS: SampleProblem[] = [
  // LỚP 6
  {
    id: 'lop6-midpoint',
    title: 'Đoạn thẳng & Trung điểm M',
    grade: 6,
    dimension: '2d',
    level: 'Toán Lớp 6',
    text: 'Vẽ đoạn thẳng AB và lấy điểm M là trung điểm của đoạn thẳng AB.',
    checks: [
      { kind: 'has_segment', label: 'Vẽ được đoạn thẳng AB' },
      { kind: 'has_midpoint', label: 'Xác định đúng trung điểm M chia đôi AB' },
    ],
  },
  {
    id: 'lop6-bisector',
    title: 'Góc & Tia phân giác',
    grade: 6,
    dimension: '2d',
    level: 'Toán Lớp 6',
    text: 'Cho tam giác ABC nhọn, vẽ tia phân giác AD của góc BAC và đo số đo góc.',
    checks: [
      { kind: 'has_triangle', label: 'Dựng được tam giác 3 cạnh' },
      { kind: 'has_bisector', label: 'Vẽ được tia phân giác chia đôi góc' },
    ],
  },

  // LỚP 7
  {
    id: 'lop7-iso-perp',
    title: 'Tam giác cân & Đường trung trực',
    grade: 7,
    dimension: '2d',
    level: 'Toán Lớp 7',
    text: 'Cho tam giác ABC cân tại A. Kẻ đường cao AH vuông góc với BC và vẽ đường trung trực của AB.',
    checks: [
      { kind: 'has_triangle', label: 'Dựng được tam giác ABC' },
      { kind: 'has_perpendicular', label: 'Kẻ được đường vuông góc / trung trực' },
    ],
  },
  {
    id: 'lop7-centroid',
    title: 'Tam giác đều & Trọng tâm G',
    grade: 7,
    dimension: '2d',
    level: 'Toán Lớp 7',
    text: 'Cho tam giác đều ABC, gọi M là trung điểm BC, N là trung điểm AC. Nối AM, BN cắt nhau tại trọng tâm G.',
    checks: [
      { kind: 'has_triangle', label: 'Dựng được tam giác ABC' },
      { kind: 'has_midpoint', label: 'Lấy được trung điểm cạnh' },
      { kind: 'has_intersection', label: 'Xác định giao điểm G của hai trung tuyến' },
    ],
  },

  // LỚP 8
  {
    id: 'lop8-right-tri',
    title: 'Tam giác vuông, đường cao & hình chiếu',
    grade: 8,
    dimension: '2d',
    level: 'Toán Lớp 8',
    text: 'Cho tam giác ABC vuông tại A, kẻ đường cao AH vuông góc với BC. Gọi M, N lần lượt là trung điểm của AB, AC. Kẻ HD vuông góc với AB, HE vuông góc với AC. Nối DE.',
    checks: [
      { kind: 'has_triangle', label: 'Dựng được tam giác vuông ABC' },
      { kind: 'has_perpendicular', label: 'Hạ được các đường cao vuông góc' },
      { kind: 'has_midpoint', label: 'Lấy được trung điểm M, N' },
    ],
  },
  {
    id: 'lop8-parallelogram',
    title: 'Hình bình hành & Tâm đối xứng O',
    grade: 8,
    dimension: '2d',
    level: 'Toán Lớp 8',
    text: 'Cho hình bình hành ABCD. Gọi O là giao điểm của AC và BD. Lấy M là trung điểm của AB, qua M kẻ đường thẳng song song với BC.',
    checks: [
      { kind: 'has_quad', label: 'Dựng được tứ giác 4 cạnh' },
      { kind: 'has_intersection', label: 'Xác định giao điểm O của hai đường chéo' },
      { kind: 'has_parallel', label: 'Dựng được đường thẳng song song' },
    ],
  },

  // LỚP 9
  {
    id: 'lop9-tri-ortho',
    title: 'Tam giác nội tiếp (O) & Trực tâm H',
    grade: 9,
    dimension: '2d',
    level: 'Toán Lớp 9',
    text: 'Cho tam giác ABC nhọn nội tiếp đường tròn (O). Kẻ các đường cao AD, BE, CF cắt nhau tại H. Gọi M là trung điểm của BC. Nối DE, EF.',
    checks: [
      { kind: 'has_circle', label: 'Vẽ được đường tròn (O)' },
      { kind: 'has_triangle', label: 'Dựng được tam giác ABC' },
      { kind: 'has_perpendicular', label: 'Kẻ được đường cao vuông góc' },
      { kind: 'has_midpoint', label: 'Lấy được trung điểm M của BC' },
    ],
  },
  {
    id: 'lop9-two-tangents',
    title: 'Hai tiếp tuyến cắt nhau (O)',
    grade: 9,
    dimension: '2d',
    level: 'Toán Lớp 9',
    text: 'Cho đường tròn (O) và điểm M nằm ngoài đường tròn. Kẻ hai tiếp tuyến MA, MB với (O). Gọi H là giao điểm của OM và AB.',
    checks: [
      { kind: 'has_circle', label: 'Dựng được đường tròn (O)' },
      { kind: 'has_tangent', label: 'Vẽ được tiếp tuyến với đường tròn (O)' },
      { kind: 'has_intersection', label: 'Xác định giao điểm H của OM và AB' },
    ],
  },

  // LỚP 10
  {
    id: 'lop10-orthocenter-circle',
    title: 'Đường tròn ngoại tiếp & Đường trung tuyến',
    grade: 10,
    dimension: '2d',
    level: 'Toán Lớp 10',
    text: 'Cho tam giác ABC nội tiếp đường tròn (O). Gọi M là trung điểm của BC, kẻ đường trung tuyến AM. Gọi G là trọng tâm tam giác ABC.',
    checks: [
      { kind: 'has_triangle', label: 'Dựng được tam giác ABC' },
      { kind: 'has_circle', label: 'Dựng được đường tròn ngoại tiếp' },
      { kind: 'has_midpoint', label: 'Lấy trung điểm M của BC' },
    ],
  },

  // LỚP 11
  {
    id: 'lop11-pyramid-sa',
    title: 'Hình chóp S.ABCD (SA ⊥ đáy) & Thiết diện',
    grade: 11,
    dimension: '3d',
    level: 'Toán Lớp 11',
    text: 'Cho hình chóp S.ABCD có đáy ABCD là hình vuông, SA vuông góc với đáy. Gọi O là giao điểm của AC và BD. Gọi M là trung điểm của SC, H là hình chiếu của A lên SB. Xét mặt phẳng (AMH).',
  },
  {
    id: 'lop11-prism-3d',
    title: "Lăng trụ đứng ABC.A'B'C' & Thiết diện",
    grade: 11,
    dimension: '3d',
    level: 'Toán Lớp 11',
    text: "Cho hình lăng trụ đứng ABC.A'B'C'. Gọi M, N lần lượt là trung điểm của A'B' và A'C'. Xét thiết diện (AMN).",
  },

  // LỚP 12
  {
    id: 'lop12-pyramid-ratio',
    title: 'Khối chóp S.ABCD & Điểm chia tỉ lệ 1/3',
    grade: 12,
    dimension: '3d',
    level: 'Toán Lớp 12',
    text: 'Cho hình chóp S.ABCD có đáy là hình vuông, SA vuông góc với đáy. Trên SC lấy điểm M sao cho SM = 1/3 SC. Gọi O là giao điểm của AC và BD. Xét mặt phẳng (AMO).',
  },
  {
    id: 'lop12-cone',
    title: 'Khối nón tròn xoay & Thiết diện qua trục',
    grade: 12,
    dimension: '3d',
    level: 'Toán Lớp 12',
    text: 'Cho hình nón đỉnh S, tâm đáy O.',
  },
];
