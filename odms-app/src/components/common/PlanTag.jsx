import { Tag } from 'antd';
import { getPlanColorName } from '../../utils/planColors.js';

/**
 * One consistent plan badge for the whole app.
 *
 * Core tiers use AntD's preset colours (the light/faint style). Custom plans
 * get a UNIQUE hue, rendered in the SAME faint style (tinted background +
 * coloured text + soft border) instead of a solid dark tag — so every plan
 * badge looks visually consistent.
 *
 * Usage: <PlanTag plan={key}>{label}</PlanTag>
 * Extra props (style, etc.) are forwarded and merged.
 */
const PlanTag = ({ plan, children, style, ...rest }) => {
  const c = getPlanColorName(plan); // preset name for core, '#hex' for custom

  // Custom plan → build the faint style manually (AntD only auto-generates
  // the light variant for its own preset names). 8-digit hex = colour+alpha.
  if (typeof c === 'string' && c.startsWith('#')) {
    return (
      <Tag
        style={{
          color: c,
          background: `${c}1A`, // ~10% tint
          borderColor: `${c}55`, // ~33% border
          ...style,
        }}
        {...rest}
      >
        {children}
      </Tag>
    );
  }

  // Core tier (or unknown) → AntD preset light style, unchanged.
  return (
    <Tag color={c} style={style} {...rest}>
      {children}
    </Tag>
  );
};

export default PlanTag;
