//! A Windows command line from a program and its arguments, quoted so that the C runtime (and Go's, which reads
//! cloudflared's) gives back exactly those arguments. Pure, so it is tested on every platform.

/// One argument as it goes on a command line: as it is when it holds no space, tab, newline or quote; else in quotes,
/// with every run of backslashes before a quote, or before the closing quote, doubled.
pub fn quote_arg(arg: &str) -> String {
    if !arg.is_empty() && !arg.contains([' ', '\t', '\n', '\u{b}', '"']) {
        return arg.to_string();
    }
    let mut out = String::with_capacity(arg.len() + 2);
    out.push('"');
    let mut backslashes = 0;
    for c in arg.chars() {
        match c {
            '\\' => backslashes += 1,
            '"' => {
                out.extend(std::iter::repeat_n('\\', backslashes * 2 + 1));
                out.push('"');
                backslashes = 0;
            }
            _ => {
                out.extend(std::iter::repeat_n('\\', backslashes));
                out.push(c);
                backslashes = 0;
            }
        }
    }
    out.extend(std::iter::repeat_n('\\', backslashes * 2));
    out.push('"');
    out
}

/// The command line that runs `program` with `args`.
pub fn command_line(program: &str, args: &[String]) -> String {
    std::iter::once(program).chain(args.iter().map(String::as_str)).map(quote_arg).collect::<Vec<_>>().join(" ")
}

#[cfg(test)] mod tests { use super::*;
  #[test] fn plain_arguments_stay_as_they_are() {
    for a in ["tunnel", "--no-autoupdate", "127.0.0.1:0", "http://127.0.0.1:53817", r"C:\Users\Kat\cloudflared.exe", r"a\b\"] { assert_eq!(quote_arg(a), a, "{a}"); }
  }
  #[test] fn spaces_quotes_and_backslashes_are_quoted_as_the_c_runtime_reads_them() {
    assert_eq!(quote_arg(""), r#""""#);
    assert_eq!(quote_arg("a b"), r#""a b""#);
    assert_eq!(quote_arg("tab\there"), "\"tab\there\"");
    assert_eq!(quote_arg(r#"say "hi""#), r#""say \"hi\"""#);
    assert_eq!(quote_arg(r#"a\"b"#), r#""a\\\"b""#);
    assert_eq!(quote_arg(r"a b\"), r#""a b\\""#);
    assert_eq!(quote_arg(r"C:\Program Files\x\"), r#""C:\Program Files\x\\""#);
    assert_eq!(quote_arg(r"C:\a b\c"), r#""C:\a b\c""#);
  }
  #[test] fn the_command_line_quotes_a_program_path_with_spaces() {
    let args = ["tunnel", "--no-autoupdate", "--metrics", "127.0.0.1:0", "--url", "http://127.0.0.1:53817"].map(String::from);
    assert_eq!(command_line(r"C:\Users\Kat Smith\AppData\Local\Programs\MiniDJ\resources\bin\cloudflared.exe", &args),
      r#""C:\Users\Kat Smith\AppData\Local\Programs\MiniDJ\resources\bin\cloudflared.exe" tunnel --no-autoupdate --metrics 127.0.0.1:0 --url http://127.0.0.1:53817"#);
    assert_eq!(command_line(r"C:\x\cloudflared.exe", &[]), r"C:\x\cloudflared.exe");
  }
}
