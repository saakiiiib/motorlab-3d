"""
Generates GetDP (.pro) nonlinear 2D magnetostatic formulation for the EC-4pole 30 cross-section.
"""
import math
from motor_params import GEOM, PM, MU0, nu_b2_table, coil_side_area

def generate_pro(pro_path: str, ia: float, ib: float, ic: float, geom: dict = None, out_prefix: str = "res"):
    g = geom or GEOM
    L_stk = g["L_stack"]
    N_c = g["N_c"]
    R_ag_in = g["R_ag_in"]
    R_ag_out = g["R_ag_out"]
    Br = PM["Br"]
    mur = PM["mur"]
    Hc = Br / (MU0 * mur)
    A_coil_side = coil_side_area(g)

    # Format (B^2, nu) pairs for GetDP InterpolationLinear
    nu_pts = nu_b2_table()
    nu_pairs = ", ".join(f"{b2:.6e}, {nu:.6e}" for b2, nu in nu_pts)

    pro = f"""// Nonlinear 2D Magnetostatic FEA (A_z formulation) for Maxon EC-4pole 30
Group {{
  Shaft      = Region[100];
  RotorIron  = Region[101];
  MagN       = Region[102];
  MagS       = Region[103];
  AirRotor   = Region[104];
  AirAgIn    = Region[105];
  AirAgMid   = Region[106];
  AirAgOut   = Region[107];
  StatorIron = Region[108];
  AirOuter   = Region[110];

  CoilAPos   = Region[201];
  CoilANeg   = Region[202];
  CoilBPos   = Region[203];
  CoilBNeg   = Region[204];
  CoilCPos   = Region[205];
  CoilCNeg   = Region[206];

  OuterBnd   = Region[300];

  Iron       = Region[{{RotorIron, StatorIron}}];
  Magnets    = Region[{{MagN, MagS}}];
  Coils      = Region[{{CoilAPos, CoilANeg, CoilBPos, CoilBNeg, CoilCPos, CoilCNeg}}];
  AirAll     = Region[{{Shaft, AirRotor, AirAgIn, AirAgMid, AirAgOut, AirOuter, Coils}}];
  Domain     = Region[{{Iron, Magnets, AirAll}}];
}}

Function {{
  mu0 = {MU0:.12e};
  nu0 = 1.0 / mu0;
  nu_pm = 1.0 / (mu0 * {mur:.6f});
  Hc = {Hc:.8e};
  L_stk = {L_stk:.8e};
  N_c = {N_c};
  R_ag_in = {R_ag_in:.8e};
  R_ag_out = {R_ag_out:.8e};

  // Nonlinear M270-35A steel reluctivity nu(B^2) and dnu/d(B^2)
  nu_steel[] = InterpolationLinear[$1] {{ {nu_pairs} }};
  dnu_steel[] = dInterpolationLinear[$1] {{ {nu_pairs} }};

  nu[AirAll]  = nu0;
  nu[Magnets] = nu_pm;
  nu[Iron]    = nu_steel[SquNorm[$1]];

  // Newton-Raphson Jacobian tensor: dH/dB - nu*I = 2 * dnu/d(B^2) * (B outer B)
  dhdb_nl[Iron] = 2.0 * dnu_steel[SquNorm[$1]] * Tensor[
    CompX[$1]*CompX[$1], CompX[$1]*CompY[$1], 0.,
    CompY[$1]*CompX[$1], CompY[$1]*CompY[$1], 0.,
    0.,                  0.,                  0.
  ];

  // Radial permanent magnet coercive field H_c (outward in MagN, inward in MagS)
  r_xy[] = Sqrt[X[]*X[] + Y[]*Y[]] + 1e-15;
  hc[MagN] = Vector[ Hc * X[] / r_xy[],  Hc * Y[] / r_xy[], 0.];
  hc[MagS] = Vector[-Hc * X[] / r_xy[], -Hc * Y[] / r_xy[], 0.];

  // Coil area (each Physical Surface CoilXPos has TWO tooth coil sides)
  A_coil_side = {A_coil_side:.10e};
  Ia = {ia:.10e};
  Ib = {ib:.10e};
  Ic = {ic:.10e};

  js[CoilAPos] = Vector[0., 0.,  N_c * Ia / A_coil_side];
  js[CoilANeg] = Vector[0., 0., -N_c * Ia / A_coil_side];
  js[CoilBPos] = Vector[0., 0.,  N_c * Ib / A_coil_side];
  js[CoilBNeg] = Vector[0., 0., -N_c * Ib / A_coil_side];
  js[CoilCPos] = Vector[0., 0.,  N_c * Ic / A_coil_side];
  js[CoilCNeg] = Vector[0., 0., -N_c * Ic / A_coil_side];
}}

Jacobian {{
  {{ Name Vol; Case {{ {{ Region All; Jacobian Vol; }} }} }}
}}

Integration {{
  {{ Name Int;
    Case {{
      {{ Type Gauss;
        Case {{
          {{ GeoElement Triangle; NumberOfPoints 4; }}
          {{ GeoElement Quadrangle; NumberOfPoints 4; }}
        }}
      }}
    }}
  }}
}}

Constraint {{
  {{ Name DirA;
    Case {{
      {{ Region OuterBnd; Value 0.; }}
    }}
  }}
}}

FunctionSpace {{
  {{ Name Hcurl_a; Type Form1P;
    BasisFunction {{
      {{ Name se; NameOfCoef ae; Function BF_PerpendicularEdge;
        Support Domain; Entity NodesOf[ All ]; }}
    }}
    Constraint {{
      {{ NameOfCoef ae; EntityType NodesOf; NameOfConstraint DirA; }}
    }}
  }}
}}

Formulation {{
  {{ Name MagSta_a; Type FemEquation;
    Quantity {{
      {{ Name a; Type Local; NameOfSpace Hcurl_a; }}
    }}
    Equation {{
      Galerkin {{ [ nu[] * Dof{{d a}} , {{d a}} ]; In AirAll; Jacobian Vol; Integration Int; }}
      Galerkin {{ [ nu[] * Dof{{d a}} , {{d a}} ]; In Magnets; Jacobian Vol; Integration Int; }}
      Galerkin {{ [ nu[{{d a}}] * Dof{{d a}} , {{d a}} ]; In Iron; Jacobian Vol; Integration Int; }}
      Galerkin {{ JacNL [ dhdb_nl[{{d a}}] * Dof{{d a}} , {{d a}} ]; In Iron; Jacobian Vol; Integration Int; }}
      Galerkin {{ [ -hc[] , {{d a}} ]; In Magnets; Jacobian Vol; Integration Int; }}
      Galerkin {{ [ -js[] , {{a}} ]; In Coils; Jacobian Vol; Integration Int; }}
    }}
  }}
}}

Resolution {{
  {{ Name MagSta_a;
    System {{
      {{ Name A; NameOfFormulation MagSta_a; }}
    }}
    Operation {{
      InitSolution[A];
      IterativeLoop[30, 1e-6, 1.0] {{
        GenerateJac[A]; SolveJac[A];
      }}
      SaveSolution[A];
    }}
  }}
}}

PostProcessing {{
  {{ Name MagSta_a; NameOfFormulation MagSta_a;
    Quantity {{
      {{ Name az; Value {{ Local {{ [ CompZ[{{a}}] ]; In Domain; Jacobian Vol; }} }} }}
      {{ Name b;  Value {{ Local {{ [ {{d a}} ]; In Domain; Jacobian Vol; }} }} }}
      {{ Name bnorm; Value {{ Local {{ [ Norm[{{d a}}] ]; In Domain; Jacobian Vol; }} }} }}

      // Arkkio torque integral over AirAgMid annulus:
      // T = (L_stk / (mu0 * (R_ag_out - R_ag_in))) * int_AirAgMid r * B_r * B_theta dS
      {{ Name torque;
        Value {{
          Integral {{
            [ (L_stk / (mu0 * (R_ag_out - R_ag_in))) *
              ( (CompX[{{d a}}]*X[] + CompY[{{d a}}]*Y[]) * (-CompX[{{d a}}]*Y[] + CompY[{{d a}}]*X[]) ) /
              Sqrt[X[]*X[] + Y[]*Y[] + 1e-30] ];
            In AirAgMid; Jacobian Vol; Integration Int;
          }}
        }}
      }}

      // Phase flux linkages: lambda_X = N_c * L_stk * ( (1/A_side) int_CoilXPos A_z dS - (1/A_side) int_CoilXNeg A_z dS )
      // Note: CoilXPos contains BOTH opposite coils (2 * A_coil_side), so int / A_coil_side automatically sums both coils in series!
      {{ Name flux_A_pos; Value {{ Integral {{ [ (N_c * L_stk / A_coil_side) * CompZ[{{a}}] ]; In CoilAPos; Jacobian Vol; Integration Int; }} }} }}
      {{ Name flux_A_neg; Value {{ Integral {{ [ (N_c * L_stk / A_coil_side) * CompZ[{{a}}] ]; In CoilANeg; Jacobian Vol; Integration Int; }} }} }}
      {{ Name flux_B_pos; Value {{ Integral {{ [ (N_c * L_stk / A_coil_side) * CompZ[{{a}}] ]; In CoilBPos; Jacobian Vol; Integration Int; }} }} }}
      {{ Name flux_B_neg; Value {{ Integral {{ [ (N_c * L_stk / A_coil_side) * CompZ[{{a}}] ]; In CoilBNeg; Jacobian Vol; Integration Int; }} }} }}
      {{ Name flux_C_pos; Value {{ Integral {{ [ (N_c * L_stk / A_coil_side) * CompZ[{{a}}] ]; In CoilCPos; Jacobian Vol; Integration Int; }} }} }}
      {{ Name flux_C_neg; Value {{ Integral {{ [ (N_c * L_stk / A_coil_side) * CompZ[{{a}}] ]; In CoilCNeg; Jacobian Vol; Integration Int; }} }} }}
      {{ Name coil_area;  Value {{ Integral {{ [ 1.0 ]; In CoilAPos; Jacobian Vol; Integration Int; }} }} }}
    }}
  }}
}}

PostOperation {{
  {{ Name GlobalQuantities; NameOfPostProcessing MagSta_a;
    Operation {{
      Print[ torque[AirAgMid],     OnGlobal, Format Table, File "{out_prefix}_torque.txt" ];
      Print[ flux_A_pos[CoilAPos], OnGlobal, Format Table, File "{out_prefix}_fap.txt" ];
      Print[ flux_A_neg[CoilANeg], OnGlobal, Format Table, File "{out_prefix}_fan.txt" ];
      Print[ flux_B_pos[CoilBPos], OnGlobal, Format Table, File "{out_prefix}_fbp.txt" ];
      Print[ flux_B_neg[CoilBNeg], OnGlobal, Format Table, File "{out_prefix}_fbn.txt" ];
      Print[ flux_C_pos[CoilCPos], OnGlobal, Format Table, File "{out_prefix}_fcp.txt" ];
      Print[ flux_C_neg[CoilCNeg], OnGlobal, Format Table, File "{out_prefix}_fcn.txt" ];
      Print[ coil_area[CoilAPos],  OnGlobal, Format Table, File "{out_prefix}_area.txt" ];
    }}
  }}
  {{ Name FieldExport; NameOfPostProcessing MagSta_a;
    Operation {{
      Print[ b,  OnElementsOf Domain, Format NodeTable, File "{out_prefix}_b.txt" ];
      Print[ az, OnElementsOf Domain, Format NodeTable, File "{out_prefix}_az.txt" ];
    }}
  }}
}}
"""
    with open(pro_path, "w") as f:
        f.write(pro)
