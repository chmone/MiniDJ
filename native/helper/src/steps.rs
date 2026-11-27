//! Running every step of a fail-open operation (portable, so it is tested everywhere).

/// Runs `step` on every item, even after one fails, and then returns the first error, if any.
pub fn try_all<I: IntoIterator, E>(items: I, mut step: impl FnMut(I::Item) -> Result<(), E>) -> Result<(), E> {
    let mut first = None;
    for item in items {
        if let Err(e) = step(item) {
            first.get_or_insert(e);
        }
    }
    first.map_or(Ok(()), Err)
}

#[cfg(test)] mod tests { use super::*;
  #[test] fn runs_every_step_and_returns_the_first_error() {
    let mut ran = Vec::new();
    let r = try_all([1, 2, 3, 4], |n| { ran.push(n); if n % 2 == 0 { Err(format!("step {n}")) } else { Ok(()) } });
    assert_eq!(r, Err("step 2".to_string()));
    assert_eq!(ran, vec![1, 2, 3, 4]);
    assert_eq!(try_all([1, 3], |_| Ok::<(), String>(())), Ok(()));
  }
}
