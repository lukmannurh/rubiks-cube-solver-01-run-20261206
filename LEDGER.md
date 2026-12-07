# LEDGER — rubiks-cube-solver-01-run-20261206

## Build
- Solver two-phase Kociemba ditulis sendiri dari nol (Node 22, tanpa
  dependensi), diadaptasi dari entri milik sendiri run 20261129: model cubie,
  koordinat twist/flip/slice/permutasi, move table + pruning table BFS
  dibangun saat startup (~2 dtk, diukur terpisah), pencarian IDA* two-phase
  dengan cutoff node budget, tanpa baca jam/env. Pencarian 3 orientasi
  (sumbu U/D, R/L, F/B) lewat rotasi facelet 3D. Perubahan utama vs 29 Nov:
  budget node 300M → **50M** (alasan di bawah). Tidak ada kode dari kit
  baselines/ yang disalin; starter/ hanya dipakai sebagai kerangka repo.
- File: main.ts, LICENSE MIT (Copyright 2026 Lukman Nurhakim), README.md,
  .makefun/owner.json (wallet akun). Ukuran repo 28.560 B (grader),
  jauh di bawah cap 1 MiB.

## Practice set baru (round 34540713)
- Verifikasi: 0 overlap digest cube.txt dengan practice set 29 Nov
  (10/10 digest berbeda). Par per instance (manifest): i001 16, i002 14,
  i003 15, i004 14, i005 16, i006 14, i007 16, i008 15, i009 15, i010 15.

## Baseline house di practice set baru
- two-phase 1.0.0 (kit baselines/): skor **585.405**, wall 1,9 dtk,
  10/10 answered. (Di practice set lama: 564.967.)

## Kurva budget (grade-local --driver process, practice set baru)
| Budget | Skor | Wall lokal | Per instance |
|---|---|---|---|
| 50M | **647.940** | 4,1–4,3 dtk | i001 664399, i002 592000, i003 608163, i004 592000, i005 767313, i006 634349, i007 664399, i008 698615, i009 650000, i010 608163 |
| 100M | 662.679 | 6,3–6,7 dtk | sama kecuali i010 755556 |
| 200M | 666.863 | 10,5 dtk | sama kecuali i003 650000, i010 755556 |

- Dipilih 50M: 100M hanya +14.739 (+2,3%) dengan wall +55%, 200M hanya
  +4.184 lagi dengan wall +57%. Entri 29 Nov (300M, wall lokal ~14 dtk)
  TIMEOUT di server ("the wall budget ran out"), jadi faktor server vs
  lokal > 4,3× — pada faktor itu 100M ≈ 29 dtk server dan 200M ≈ 45 dtk,
  sementara 50M ≈ 18 dtk, jauh di dalam budget 60 dtk dan dekat anjuran
  RULES (sekitar sepertiga, 20 dtk). Profiling: ~2 dtk dari wall adalah
  build tabel pruning (move tables ~0,6 dtk, BFS pruning ~1,3 dtk);
  optimasi build tabel tidak dikejar — penghematan < 1 dtk tidak sebanding
  risiko mengubah kode inti yang sudah terbukti.
- Kriteria berhenti: tidak terpicu — versi 50M di atas baseline sejak
  iterasi pertama (+62.535 / +10,7%); tidak ada iterasi tanpa perbaikan.

## Grading final (2× grade-local, masing-masing 2 eksekusi)
- Skor **647.940**, passed=1, 10/10 answered. Wall 4,1–4,4 dtk
  (7% dari budget 60 dtk, di dalam sepertiga).
- Determinisme: "reproduced byte for byte" di kedua grading;
  result_sha256 identik di keduanya:
  `0c3ee6b882d4472ae0cf051987c1599281f35b8f5d3cd776d882dd54ada559da`.
- Catatan: grade-local process driver di VM ini memakai node v24.22.1,
  sementara grader server memakai Node 22.23.4 — perbedaan itu hanya
  menggeser result_sha256, bukan skor (sesuai catatan grade-local).

## Deadline & kuota
- Deadline: 8 Des 2026 07:00 WIB (2026-12-08T00:00:00Z). Hadiah $150
  (50 tempat, 1st $30). Kuota: 0 terpakai untuk lomba ini; 1 slot
  dicadangkan untuk versi final ini — entri ini satu-satunya submit
  yang direncanakan.

## Submission
- (Belum disubmit — parent pipeline yang menjalankan submit.)

## Submission

- Submission: 01a24de9-9634-7790-a164-b357d2a00c15
- Commit: a4d04e40624f07b56f25e3d45d07a52a821a6934
- Repo: https://github.com/lukmannurh/rubiks-cube-solver-01-run-20261206
- Claim code: AF-5N31N-4V7BR-YRQCW-YSQ2B
- Submitted: 2026-12-07T00:31:42.084Z (parent pipeline)
