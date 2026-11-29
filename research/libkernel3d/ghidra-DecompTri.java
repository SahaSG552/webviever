import ghidra.app.script.GhidraScript;
import ghidra.app.decompiler.*;
import ghidra.program.model.listing.*;
import ghidra.program.model.address.*;
import java.io.*;

public class DecompTri extends GhidraScript {
    public void run() throws Exception {
        String[] args = getScriptArgs();
        PrintWriter out = new PrintWriter(new FileWriter(args[0]));
        DecompInterface di = new DecompInterface();
        DecompileOptions opts = new DecompileOptions();
        di.setOptions(opts);
        di.openProgram(currentProgram);
        for (int i = 1; i < args.length; i++) {
            Address a = currentProgram.getAddressFactory().getAddress(args[i]);
            Function f = getFunctionAt(a);
            if (f == null) f = createFunction(a, "fn_" + args[i]);
            if (f == null) { out.println("//==== " + args[i] + " : FUNCTION CREATE FAILED"); continue; }
            DecompileResults res = di.decompileFunction(f, 180, monitor);
            out.println("//==== " + args[i] + " " + f.getName());
            out.println(res.getDecompiledFunction() != null ? res.getDecompiledFunction().getC() : "// decomp fail: " + res.getErrorMessage());
            out.flush();
        }
        out.close();
        println("DONE");
    }
}
