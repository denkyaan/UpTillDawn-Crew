-- No table privileges required: the reader receives only these scoped booleans.
select upt_private.main_staff_trial_fixture_readiness($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::text) as checks;
