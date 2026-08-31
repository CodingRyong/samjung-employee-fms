export function FmsCampaign({ operational = false }: { operational?: boolean }) {
  if (!operational) {
    return (
      <aside aria-hidden="true" className="login-campaign">
        <div className="campaign-topline">
          <span className="campaign-signal" />
          <span>SAMJUNG · FIELD MANAGEMENT SYSTEM</span>
        </div>
        <div className="campaign-title">
          <span>WORK.</span>
          <span>STATUS.</span>
          <span>NOW.</span>
        </div>
        <div className="campaign-footer">
          <span>01 / 출근</span>
          <span>02 / 외근</span>
          <span>03 / 휴가</span>
        </div>
      </aside>
    );
  }

  return (
    <aside aria-hidden="true" className="login-campaign fms-login-campaign">
      <div className="campaign-topline">
        <span className="campaign-signal" />
        <span className="campaign-brand-copy">
          <strong>SAMJUNG</strong>
          <small>FIELD MANAGEMENT SYSTEM</small>
        </span>
      </div>
      <div className="campaign-message">
        <p className="campaign-title">
          <span>FIELD</span>
          <span>MANAGEMENT</span>
          <span>SYSTEM</span>
        </p>
        <h2>
          직원 상태를
          <strong>더 빠르고 정확하게</strong>
        </h2>
      </div>
    </aside>
  );
}
