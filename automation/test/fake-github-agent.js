const { PROMPT, MODEL, GITHUB_RUN_ID, GITHUB_TOKEN } = process.env;

if (PROMPT === 'fail') process.exit(1);
if (PROMPT === 'hang') {
  setInterval(() => {}, 1000);
} else {
  const isExpected =
    process.argv.slice(2).join(' ') === 'github run' &&
    PROMPT === 'Привет' &&
    MODEL === 'provider/model' &&
    GITHUB_RUN_ID === '1' &&
    GITHUB_TOKEN === undefined;
  process.exit(isExpected ? 0 : 2);
}
