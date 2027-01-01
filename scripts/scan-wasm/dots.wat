;; The sums the mat reader spends its time on, four numbers at a time. All places are in bytes.
;; Built by hand into src/lib/scan/dots.ts: wat2wasm (npm "wabt") with simd, then base64.
(module
  (memory (export "memory") 1)
  ;; out[i] = vec . mat[i] for `count` rows of `n` numbers; n is a multiple of 8
  (func (export "dots") (param $vec i32) (param $mat i32) (param $count i32) (param $n i32) (param $out i32)
    (local $a i32) (local $end i32) (local $s v128) (local $t v128)
    (local.set $end (i32.add (local.get $vec) (i32.shl (local.get $n) (i32.const 2))))
    (block $done (loop $row
      (br_if $done (i32.eqz (local.get $count)))
      (local.set $s (v128.const f32x4 0 0 0 0)) (local.set $t (v128.const f32x4 0 0 0 0))
      (local.set $a (local.get $vec))
      (loop $next
        (local.set $s (f32x4.add (local.get $s) (f32x4.mul (v128.load (local.get $a)) (v128.load (local.get $mat)))))
        (local.set $t (f32x4.add (local.get $t) (f32x4.mul (v128.load offset=16 (local.get $a)) (v128.load offset=16 (local.get $mat)))))
        (local.set $a (i32.add (local.get $a) (i32.const 32)))
        (local.set $mat (i32.add (local.get $mat) (i32.const 32)))
        (br_if $next (i32.lt_u (local.get $a) (local.get $end))))
      (local.set $s (f32x4.add (local.get $s) (local.get $t)))
      (f32.store (local.get $out) (f32.add
        (f32.add (f32x4.extract_lane 0 (local.get $s)) (f32x4.extract_lane 1 (local.get $s)))
        (f32.add (f32x4.extract_lane 2 (local.get $s)) (f32x4.extract_lane 3 (local.get $s)))))
      (local.set $out (i32.add (local.get $out) (i32.const 4)))
      (local.set $count (i32.sub (local.get $count) (i32.const 1)))
      (br $row))))
  ;; Copies `rows` rows of `wide` bytes that are `stride` bytes apart to one after another; wide is a multiple of 16
  (func (export "gather") (param $from i32) (param $stride i32) (param $rows i32) (param $wide i32) (param $to i32)
    (local $x i32)
    (block $done (loop $row
      (br_if $done (i32.eqz (local.get $rows)))
      (local.set $x (i32.const 0))
      (loop $next
        (v128.store (i32.add (local.get $to) (local.get $x)) (v128.load (i32.add (local.get $from) (local.get $x))))
        (br_if $next (i32.lt_u (local.tee $x (i32.add (local.get $x) (i32.const 16))) (local.get $wide))))
      (local.set $to (i32.add (local.get $to) (local.get $wide)))
      (local.set $from (i32.add (local.get $from) (local.get $stride)))
      (local.set $rows (i32.sub (local.get $rows) (i32.const 1)))
      (br $row)))))
