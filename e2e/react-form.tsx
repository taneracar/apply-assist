/**
 * A synthetic React-controlled application form for the end-to-end test.
 * It submits to nowhere and shows its own state so the test can read what
 * React (not just the DOM) believes the answers are.
 */
import { useState } from "react";
import { createRoot } from "react-dom/client";

function Form() {
  const [s, setS] = useState({ first: "", last: "", email: "", state: "", auth: "", gender: "" });
  const [submitted, setSubmitted] = useState(false);
  const on = (k: keyof typeof s) => (e: { target: { value: string } }) => setS({ ...s, [k]: e.target.value });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setSubmitted(true);
      }}
    >
      <h1>Synthetic application (test page)</h1>
      <label htmlFor="first">First name</label>
      <input id="first" value={s.first} onChange={on("first")} required />
      <label htmlFor="last">Last name</label>
      <input id="last" value={s.last} onChange={on("last")} required />
      <label htmlFor="email">Email</label>
      <input id="email" type="email" value={s.email} onChange={on("email")} required />
      <label htmlFor="state">State</label>
      <select id="state" value={s.state} onChange={on("state")}>
        <option value="">Select…</option>
        <option value="AZ">Arizona</option>
        <option value="CA">California</option>
      </select>
      <fieldset>
        <legend>Are you legally authorized to work in the United States?</legend>
        <label>
          <input type="radio" name="auth" value="Y" checked={s.auth === "Y"} onChange={on("auth")} /> Yes
        </label>
        <label>
          <input type="radio" name="auth" value="N" checked={s.auth === "N"} onChange={on("auth")} /> No
        </label>
      </fieldset>
      <label htmlFor="gender">Gender</label>
      <select id="gender" value={s.gender} onChange={on("gender")}>
        <option value="">Select…</option>
        <option>Male</option>
        <option>Female</option>
      </select>
      <button type="submit">Submit</button>
      <output id="react-state">{JSON.stringify(s)}</output>
      <output id="submitted">{submitted ? "submitted" : "not submitted"}</output>
    </form>
  );
}

createRoot(document.getElementById("root")!).render(<Form />);
