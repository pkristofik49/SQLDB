export const isOracleTns = (profile) =>
  profile?.type === 'oracle' && profile.oracleConnectionType === 'tns';

export function oracleTnsIdentity(profile) {
  return isOracleTns(profile)
    ? [
        'tns',
        profile.oracleTnsAlias || '',
        profile.oracleConfigDir || '',
        profile.oracleClientLibDir || '',
        profile.oracleMode || 'thin',
      ]
    : [];
}

export function validTnsAlias(alias) {
  return (
    typeof alias === 'string' &&
    alias.length <= 250 &&
    /^[\p{L}\p{N}_$][\p{L}\p{N}_.#$-]*$/u.test(alias)
  );
}
